begin;

do $$ declare definition text; updated text;
begin
 if to_regprocedure('public.period_recognition_publish(text,date,uuid,text)') is null
   or to_regprocedure('eba_private.hub_is_active()') is null
   or to_regclass('public.staff_memberships') is null then
   raise exception 'Recognition publication prerequisites are missing; run the read-only preflight first';
 end if;
 definition:=pg_get_functiondef('public.period_recognition_publish(text,date,uuid,text)'::regprocedure);
 updated:=regexp_replace(definition,
   'm[.]role[[:space:]]*=[[:space:]]*''ceo''[[:space:]]+and[[:space:]]+m[.]status[[:space:]]*=[[:space:]]*''active''',
   'm.role in (''ceo'',''admin'') and m.status=''active''','g');
 if updated=definition or position('m.role in (''ceo'',''admin'') and m.status=''active''' in updated)=0 then
   raise exception 'Expected CEO publication checks were not found; no function was changed';
 end if;
 execute updated;
end $$;

notify pgrst,'reload schema';
commit;
