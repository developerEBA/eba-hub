-- Read-only post-migration verification for CEO/Admin publication access.
begin read only;
select case when to_regprocedure('public.period_recognition_publish(text,date,uuid,text)') is null then false
 else position('m.role in (''ceo'',''admin'')' in pg_get_functiondef('public.period_recognition_publish(text,date,uuid,text)'::regprocedure))>0 end as CEO_and_Admin_publish_gate;
rollback;
