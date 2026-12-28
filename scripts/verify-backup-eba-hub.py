"""Mock-only backup verification; never opens a live connection or runs pg_dump."""
import importlib.util
import io
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch, MagicMock

spec=importlib.util.spec_from_file_location("backup", Path(__file__).with_name("backup-eba-hub-encrypted.py"))
backup=importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup)

class BackupTest(unittest.TestCase):
    def test_storage_recursive_paginated_paths(self):
        fake=backup.Storage("fake-key")
        with patch.object(backup,"PAGE_SIZE",2), patch.object(fake,"json") as request:
            request.side_effect = [
                [{"id":"uuid","name":"first.pdf"},{"id":None,"name":"folder","metadata":None}],
                [{"id":"uuid2","name":"last space.png"}],
                [{"id":"uuid3","name":"voice.webm"}]
            ]
            self.assertEqual(list(fake.objects("private")), [("first.pdf",),("last space.png",),("folder","voice.webm")])
            self.assertEqual(request.call_args_list[1].args[1]["offset"],2)
            self.assertEqual(request.call_args_list[2].args[1]["prefix"],"folder")
        self.assertEqual(backup.object_path(("space folder","a#b.pdf")),"space%20folder/a%23b.pdf")
        for p in [("..",),(".",),("file/name",),("",),("x\x00",)]:
            with self.assertRaises(RuntimeError):
                backup.object_path(p)
    def test_redirect_refused(self):
        with self.assertRaises(RuntimeError):
            backup.NoRedirect().redirect_request(None,None,302,None,None,"https://elsewhere.invalid")
    def test_storage_opaque_paths_and_no_plaintext_output(self):
        storage=MagicMock()
        storage.buckets.return_value=["private"]
        storage.objects.side_effect=lambda bucket: iter([("personal","secret.docx")])
        storage.download.return_value=io.BytesIO(b"synthetic-content")
        def fake_encrypt(source,output,recipient,age):
            self.assertEqual(source.read(),b"synthetic-content")
            output.write_bytes(b"mock-ciphertext")
            return len(b"synthetic-content")
        with tempfile.TemporaryDirectory() as t,patch.object(backup,"encrypt_stream",side_effect=fake_encrypt):
            root=Path(t)
            buckets,manifest=backup.storage_dump(storage,root,"age1fake","mock-age")
            self.assertEqual(buckets,["private"])
            self.assertEqual(manifest[0]["size"],len(b"synthetic-content"))
            files=list(root.iterdir())
            self.assertEqual(len(files),1)
            self.assertRegex(files[0].name,r"^[a-f0-9]{32}\.age$")
            self.assertEqual(files[0].read_bytes(),b"mock-ciphertext")
            self.assertEqual(manifest[0]["path"],"personal/secret.docx")
            self.assertEqual(manifest[0]["encrypted_file"],files[0].name)
    def test_truncated_download_and_changed_inventory_fail(self):
        storage=MagicMock()
        storage.buckets.return_value=["private"]
        storage.objects.side_effect=lambda bucket: iter([("a",)])
        source=io.BytesIO(b"short")
        source.headers={"Content-Length":"20"}
        storage.download.return_value=source
        with tempfile.TemporaryDirectory() as t, patch.object(backup,"encrypt_stream",return_value=5):
            with self.assertRaisesRegex(RuntimeError,"truncated"):
                backup.storage_dump(storage,Path(t),"age1fake","mock-age")
        source=io.BytesIO(b"data")
        storage.download.return_value=source
        storage.objects.side_effect=[iter([("a",)]),iter([("b",)])]
        with tempfile.TemporaryDirectory() as t, patch.object(backup,"encrypt_stream",return_value=4):
            with self.assertRaisesRegex(RuntimeError,"inventory changed"):
                backup.storage_dump(storage,Path(t),"age1fake","mock-age")
    def test_db_environment_password_not_in_argv_and_read_only(self):
        proc=MagicMock()
        proc.stdout=io.BytesIO(b"synthetic database")
        proc.wait.return_value=0
        with tempfile.TemporaryDirectory() as t,patch.object(backup.subprocess,"Popen",return_value=proc) as popen,patch.object(backup,"encrypt_stream") as encrypt:
            backup.database_dump(Path(t)/"db.age","synthetic-password",Path(t)/"ca.pem","age1fake","native-pg-dump","native-age")
            command=popen.call_args.args[0]
            env=popen.call_args.kwargs["env"]
            self.assertIn("db."+backup.PROJECT+".supabase.co",command)
            self.assertNotIn("synthetic-password",command)
            self.assertEqual(env["PGSSLMODE"],"verify-full")
            self.assertEqual(env["PGOPTIONS"],"-c default_transaction_read_only=on")
            self.assertEqual(env["PGPASSWORD"],"synthetic-password")
            encrypt.assert_called_once()
        with patch.dict(os.environ,{"PGPASSWORD":"secret","SUPABASE_SERVICE_ROLE_KEY":"secret"}):
            self.assertNotIn("PGPASSWORD",backup.clean_env())
            self.assertNotIn("SUPABASE_SERVICE_ROLE_KEY",backup.clean_env())
    def test_pg_dump_failure_does_not_report_success(self):
        proc=MagicMock()
        proc.stdout=io.BytesIO(b"partial data")
        proc.wait.return_value=1
        with tempfile.TemporaryDirectory() as t,patch.object(backup.subprocess,"Popen",return_value=proc),patch.object(backup,"encrypt_stream"):
            with self.assertRaisesRegex(RuntimeError,"pg_dump failed"):
                backup.database_dump(Path(t)/"db.age","fake",Path(t)/"ca","age1fake","dump","age")
    def test_project_mismatch_fails_before_any_access(self):
        with self.assertRaisesRegex(RuntimeError,"non-EBA Hub"):
            backup.run(MagicMock(project="not-approved"))

if __name__=="__main__":
    unittest.main()
