-- Read-only schema metadata, no record content, no function bodies, no secrets.
-- Export this single result as JSON; pair with migration_ledger_inventory.sql.
select 'relation' as kind,n.nspname as schema,c.relname as name,'' as parent,'' as detail
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname in ('public','eba_private','storage') and c.relkind in ('r','p','v','m','S','i')
union all
select 'function',n.nspname,p.proname,'',pg_get_function_identity_arguments(p.oid)
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname in ('public','eba_private','storage')
union all
select 'policy',schemaname,policyname,tablename,cmd from pg_policies
where schemaname in ('public','eba_private','storage')
union all
select 'trigger',n.nspname,t.tgname,c.relname,''
from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
where not t.tgisinternal and n.nspname in ('public','eba_private','storage')
order by 1,2,3,4,5;
