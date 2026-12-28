-- Read only. This deliberately returns hashes, versions and metadata, never
-- user rows, statement bodies, credentials or storage object names.
begin transaction read only;
select version,name,cardinality(statements) as statement_count,
 md5(array_to_string(statements,E'\n')) as statement_md5,
 md5(replace(array_to_string(statements,E'\n'),E'\r\n',E'\n')) as lf_normalized_md5,
 length(replace(array_to_string(statements,E'\n'),E'\r\n',E'\n')) as lf_chars
from supabase_migrations.schema_migrations order by version;
select n.nspname,c.relkind,count(*) as objects
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname in('public','eba_private','auth','storage')
group by n.nspname,c.relkind order by 1,2;
rollback;
