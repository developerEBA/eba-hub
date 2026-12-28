#!/usr/bin/env python3
"""Native, explicit EBA Hub backup. Never run automatically; see runbook."""
import argparse
import getpass
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
from datetime import datetime, timezone
from urllib.parse import quote
from urllib.request import Request, build_opener, HTTPRedirectHandler

PROJECT = "liasjjgcluhatdghitju"
BASE = f"https://{PROJECT}.supabase.co/storage/v1"
PORT = "5432"
PAGE_SIZE = 100
SCHEMA_VERSION = 1

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("Storage redirect refused; credentials not forwarded")

def component(segment):
    if not isinstance(segment, str) or not segment or segment in (".", "..") or "/" in segment or "\x00" in segment:
        raise RuntimeError("Unexpected Storage path segment; backup stopped")
    return quote(segment, safe="")

def object_path(parts):
    return "/".join(component(part) for part in parts)

class Storage:
    def __init__(self, key):
        self.key = key
        self.opener = build_opener(NoRedirect())
    def _open(self, endpoint, body=None):
        req = Request(BASE + endpoint,
                      data=None if body is None else json.dumps(body).encode(),
                      headers={"Authorization": "Bearer " + self.key, "apikey": self.key,
                               "Content-Type": "application/json"})
        return self.opener.open(req, timeout=90)
    def json(self, endpoint, body=None):
        with self._open(endpoint, body) as response:
            return json.load(response)
    def buckets(self):
        result = self.json("/bucket")
        if not isinstance(result, list):
            raise RuntimeError("Unexpected bucket inventory response")
        ids = [b["id"] for b in result]
        if len(set(ids)) != len(ids):
            raise RuntimeError("Repeated bucket ID")
        return ids
    def objects(self, bucket):
        pending = [()]
        visited = set()
        seen = set()
        while pending:
            parts = pending.pop()
            if parts in visited:
                raise RuntimeError("Duplicate Storage prefix")
            visited.add(parts)
            offset = 0
            while True:
                page = self.json("/object/list/" + component(bucket),
                                {"prefix": "/".join(parts), "limit": PAGE_SIZE,
                                 "offset": offset, "sortBy": {"column": "name", "order": "asc"}})
                if not isinstance(page, list) or len(page) > PAGE_SIZE:
                    raise RuntimeError("Invalid Storage listing page")
                for row in page:
                    child = parts + (row["name"],)
                    object_path(child)
                    if child in seen:
                        raise RuntimeError("Storage listing changed or repeated")
                    seen.add(child)
                    if row.get("id") is None:
                        if row.get("metadata") is not None:
                            raise RuntimeError("Ambiguous Storage entry")
                        pending.append(child)
                    else:
                        yield child
                if len(page) < PAGE_SIZE:
                    break
                offset += len(page)
    def download(self, bucket, path):
        return self._open("/object/authenticated/" + component(bucket) + "/" + object_path(path))

def clean_env():
    # Never hand age an inherited password, service key or Postgres config.
    keep = {"PATH", "SYSTEMROOT", "WINDIR", "HOME", "USERPROFILE", "TMP", "TEMP", "LANG", "LC_ALL"}
    return {k:v for k,v in os.environ.items() if k.upper() in keep}

def encrypt_stream(source, output, recipient, age):
    with output.open("xb") as sink:
        proc = subprocess.Popen([age, "-r", recipient], stdin=subprocess.PIPE, stdout=sink,
                                env=clean_env())
        try:
            total = 0
            while chunk := source.read(1024*1024):
                proc.stdin.write(chunk)
                total += len(chunk)
            proc.stdin.close()
            if proc.wait() != 0:
                raise RuntimeError("age encryption failed")
            return total
        except BaseException:
            proc.kill()
            proc.wait()
            raise

def database_dump(output, password, ca_cert, recipient, pg_dump, age):
    env = clean_env() | {"PGPASSWORD":password,"PGSSLMODE":"verify-full",
                         "PGSSLROOTCERT":str(ca_cert),"PGOPTIONS":"-c default_transaction_read_only=on"}
    command = [pg_dump, "--host", f"db.{PROJECT}.supabase.co", "--port", PORT,
               "--username", "postgres", "--dbname", "postgres", "--format=custom",
               "--no-password", "--lock-wait-timeout=10000"]
    # The dump is never written unencrypted. pg_dump stdout flows into age.
    proc = subprocess.Popen(command, stdout=subprocess.PIPE, env=env, stderr=subprocess.DEVNULL)
    try:
        with proc.stdout:
            encrypt_stream(proc.stdout, output, recipient, age)
        if proc.wait() != 0:
            raise RuntimeError("pg_dump failed; check direct TLS connection, credentials and privileges")
    except BaseException:
        proc.kill()
        proc.wait()
        raise

def storage_dump(storage, destination, recipient, age):
    manifest = []
    buckets = storage.buckets()
    for bucket in buckets:
        component(bucket)
        for path in storage.objects(bucket):
            cipher = secrets.token_hex(16) + ".age"
            with storage.download(bucket,path) as source:
                expected = getattr(source, "headers", {}).get("Content-Length")
                size = encrypt_stream(source,destination/cipher,recipient,age)
                if expected is not None and int(expected) != size:
                    raise RuntimeError("Storage response truncated or changed")
            manifest.append({"bucket":bucket,"path":"/".join(path),"encrypted_file":cipher,"size":size})
    # Detect changed names/prefixes during the export; this cannot detect overwrite
    # of an object under the same path. Use an approved quiescent window.
    if set(storage.buckets()) != set(buckets):
        raise RuntimeError("Storage bucket inventory changed")
    actual = {(bucket,"/".join(path)) for bucket in buckets for path in storage.objects(bucket)}
    expected = {(item["bucket"],item["path"]) for item in manifest}
    if actual != expected:
        raise RuntimeError("Storage object inventory changed")
    return buckets,manifest

def run(args):
    import io
    if args.project != PROJECT:
        raise RuntimeError("Refusing non-EBA Hub project")
    if not re.fullmatch(r"age1[0-9a-z]+", args.recipient):
        raise RuntimeError("Use a standard age X25519 public recipient")
    out = args.destination.resolve(strict=True)
    ca = args.ca_cert.resolve(strict=True)
    if not out.is_dir() or not ca.is_file():
        raise RuntimeError("Existing destination directory and Supabase CA certificate required")
    # Refuse destinations inside this source repository. Do not commit encrypted backups.
    repo = Path(__file__).resolve().parent.parent
    if out==repo or repo in out.parents:
        raise RuntimeError("Destination must be outside source repository")
    age = shutil.which("age")
    dump = shutil.which("pg_dump")
    if not age or not dump:
        raise RuntimeError("Native age and pg_dump must already be installed")
    if input(f"Type {PROJECT} to confirm read-only export to {out}: ").strip()!=PROJECT:
        raise RuntimeError("Export cancelled")
    password=getpass.getpass("Database password (not saved): ")
    key=getpass.getpass("Authorized Storage service_role JWT (not saved): ")
    if not password or not key:
        raise RuntimeError("Both credentials required")
    started=datetime.now(timezone.utc).isoformat()
    destination=out/("eba-hub-"+datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")+"-"+secrets.token_hex(4))
    destination.mkdir(mode=0o700)
    try:
        database_dump(destination/"database.dump.age",password,ca,args.recipient,dump,age)
        del password
        storage=Storage(key)
        del key
        buckets,objects=storage_dump(storage,destination,args.recipient,age)
        meta={"format":SCHEMA_VERSION,"project":PROJECT,"started_at":started,
              "completed_at":datetime.now(timezone.utc).isoformat(),"database":"database.dump.age",
              "buckets":buckets,"objects":objects,"consistency":"Database and Storage exported separately; not atomic."}
        encrypt_stream(io.BytesIO(json.dumps(meta,ensure_ascii=False).encode()),
                       destination/"manifest.json.age",args.recipient,age)
        print(f"Encrypted export complete: {len(objects)} Storage objects. Verify offline recovery before relying on it.")
        print(destination)
    except BaseException:
        # Only our newly created random directory; never remove caller's destination.
        shutil.rmtree(destination)
        raise

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project",required=True)
    parser.add_argument("--destination",type=Path,required=True)
    parser.add_argument("--ca-cert",type=Path,required=True)
    parser.add_argument("--recipient",required=True)
    try:
        run(parser.parse_args())
    except Exception as error:
        # No URLs containing object paths, credential strings or raw server responses.
        print("Backup failed ("+type(error).__name__+"). No complete archive was created.")
        raise SystemExit(1)
