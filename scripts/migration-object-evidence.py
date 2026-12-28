"""Offline lexical CREATE-target reconciliation against read-only catalog JSON.

This is an evidence aid, not a SQL parser or migration-equivalence proof.
Never use its output as migration repair input.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
from collections import defaultdict

IDENT = r'(?:"(?:[^"]|"")*"|[A-Za-z_][\w$]*)'
QUAL = rf'{IDENT}(?:\s*\.\s*{IDENT})?'
FLAGS = re.IGNORECASE | re.MULTILINE
RULES = [
 ("function",rf'\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+({QUAL})\s*\('),
 ("relation",rf'\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|MATERIALIZED\s+VIEW|SEQUENCE)\s+(?:IF\s+NOT\s+EXISTS\s+)?({QUAL})'),
 ("index",rf'\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?({QUAL})\s+ON\s+(?:ONLY\s+)?({QUAL})'),
 ("policy",rf'\bCREATE\s+POLICY\s+({IDENT})\s+ON\s+({QUAL})'),
 ("trigger",rf'\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\s+({IDENT})\b[\s\S]{{0,600}}?\bON\s+({QUAL})'),
]
def unquote(s):
    return s[1:-1].replace('""','"') if s.startswith('"') else s.lower()
def qualified(s):
    tokens = [unquote(t) for t in re.findall(IDENT,s)]
    return ("public",tokens[0]) if len(tokens)==1 else tuple(tokens)
def targets(sql):
    # Remove line/block comments. Dollar bodies deliberately retained because
    # some historical DDL embeds CREATE in DO blocks. This is lexical only.
    sql=re.sub(r'--[^\n]*|/\*[\s\S]*?\*/',' ',sql)
    result=set()
    for kind,pattern in RULES:
        for m in re.finditer(pattern,sql,FLAGS):
            if kind in ("function","relation"):
                schema,name=qualified(m[1]); parent=""
            elif kind=="index":
                schema,parent=qualified(m[2]); _,name=qualified(m[1])
                kind2="relation"
                result.add((kind2,schema,name,""))
                continue
            else:
                name=unquote(m[1]);schema,parent=qualified(m[2])
            result.add((kind,schema,name,parent))
    return sorted(result)
def evidence(catalog,ledger,directory,excluded_versions=()):
    current=defaultdict(list)
    for row in catalog:
        key=tuple(row[k] for k in ("kind","schema","name","parent"))
        current[key].append(row["detail"])
    recorded={x["version"] for x in ledger}
    files=[f for f in sorted(directory.glob("[0-9]*_*.sql")) if f.name[:14] not in excluded_versions]
    parsed=[]
    for file in files:
        raw=file.read_bytes()
        sql=raw.decode("utf-8")
        items=targets(sql)
        parsed.append((file,raw,items))
    latest={item:file.name for file,_,items in parsed for item in items}
    source_by_file={file.name:raw.decode("utf-8") for file,raw,_ in parsed}
    report=[]
    for file,raw,items in parsed:
        if file.name[:14] in recorded:
            continue
        rows=[]
        for item in items:
            found=current.get(item,[])
            row=dict(zip(("kind","schema","name","parent"),item))
            row.update({
                "catalog_observation": "candidate-name-present" if found else ("outside-inventory-scope" if item[1] not in ("public","eba_private","storage") else "candidate-name-absent"),
                "matching_catalog_objects":len(found),
                "latest_lexical_create":latest[item],
            })
            if not found:
                marker=rf'\bDROP\s+(?:POLICY|TRIGGER|FUNCTION|VIEW|TABLE|INDEX)\s+(?:IF\s+EXISTS\s+)?(?:[\w]+\.)?"?{re.escape(item[2])}"?(?:\s|\(|;)'
                row["later_lexical_drop_references"]=[name for name,source in source_by_file.items() if name>file.name and re.search(marker,source,FLAGS)]
            if item[0]=="function":
                row["current_named_signatures"]=found
            rows.append(row)
        report.append({
            "version":file.name[:14],"file":file.name,
            "sha256":hashlib.sha256(raw).hexdigest(),
            "status":"unrecorded-equivalence-unresolved",
            "lexical_create_targets":rows,
            "note":"Name observation only. ALTER/DROP, data effects, SQL bodies, overloads, ACL/RLS, dynamic operations and supersession require individual review."
        })
    return {"recorded_versions":len(recorded),"repository_files":len(files),"unrecorded_files":len(report),"catalog_objects":len(catalog),"migrations":report}
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("catalog",type=Path)
    p.add_argument("ledger",type=Path)
    p.add_argument("--migrations",type=Path,default=Path("supabase/migrations"))
    p.add_argument("--exclude-version",action="append",default=[],help="Exclude a new unshipped draft from a historical baseline")
    args=p.parse_args()
    print(json.dumps(evidence(json.loads(args.catalog.read_text()),json.loads(args.ledger.read_text()),args.migrations,args.exclude_version),indent=2))
