// Read a JSON array exported from migration_ledger_inventory.sql; output
// metadata only. No database connection or writes; absent history != pending.
import {readFileSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {join,resolve} from "node:path";
const ledgerPath=process.argv[2];
if(!ledgerPath)throw Error("Usage: node scripts/migration-ledger-audit.mjs path/to/ledger-hashes.json");
const ledger=JSON.parse(readFileSync(ledgerPath,"utf8"));
if(!Array.isArray(ledger))throw Error("Expected an array of metadata rows");
const directory=resolve("supabase/migrations");
const files=readdirSync(directory).filter(p=>/^\d{14}_.*\.sql$/.test(p)).sort();
const md5=value=>createHash("md5").update(value).digest("hex");
const byVersion=new Map();
for(const row of ledger){
 if(!/^\d{14}$/.test(row.version)||byVersion.has(row.version))throw Error("Invalid or duplicate hosted version");
 byVersion.set(row.version,row);
}
const localVersions=new Set();
const result=files.map(file=>{
 const version=file.slice(0,14),name=file.slice(15,-4);
 if(localVersions.has(version))throw Error("Duplicate repository migration version "+version);localVersions.add(version);
 const bytes=readFileSync(join(directory,file)),host=byVersion.get(version);
 const sha256=createHash("sha256").update(bytes).digest("hex");
 const lf=bytes.toString("utf8").replace(/\r\n/g,"\n");
 const status=!host?"unrecorded-needs-equivalence-evidence":host.name!==name?"name-mismatch":host.statement_count!==1?"statement-boundary-review-required":host.statement_md5===md5(bytes)?"exact":host.lf_normalized_md5===md5(lf)?"line-ending-only":"body-mismatch";
 return {version,name,sha256,status};
});
const missing=ledger.filter(row=>!localVersions.has(row.version)).map(({version,name})=>({version,name,status:"hosted-only"}));
console.log(JSON.stringify({counts:{repository:files.length,hosted:ledger.length,unrecorded:result.filter(r=>r.status.startsWith("unrecorded")).length},migrations:[...result,...missing]},null,2));
if([...result,...missing].some(r=>/mismatch|hosted-only|review-required/.test(r.status)))process.exitCode=1;
