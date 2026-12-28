-- PROPOSED EBA Hub security phase 1. Run only after explicit production approval.
-- No records, users, attachments, schedules or policies are changed.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $preflight$
BEGIN
  IF current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION 'Expected PostgreSQL 17 or newer; re-review before applying';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.personal_calendar_entries'::regclass)
     OR (SELECT count(*) FROM pg_policy WHERE polrelid='public.personal_calendar_entries'::regclass) <> 1
     OR NOT (has_table_privilege('authenticated','public.personal_calendar_entries','SELECT')
          AND has_table_privilege('authenticated','public.personal_calendar_entries','INSERT')
          AND has_table_privilege('authenticated','public.personal_calendar_entries','UPDATE')
          AND has_table_privilege('authenticated','public.personal_calendar_entries','DELETE')) THEN
    RAISE EXCEPTION 'Calendar RLS/CRUD changed; stop and re-review';
  END IF;
  IF md5(pg_get_functiondef('eba_private.can_review_approvals()'::regprocedure)) <> '58418fd763beec28442c40f508dfdb85'
     OR md5(pg_get_functiondef('eba_private.hub_is_active()'::regprocedure)) <> '162a9601e23050e043e2c79d8cc5ac47'
     OR md5(pg_get_functiondef('eba_private.connect_is_active(uuid)'::regprocedure)) <> 'dcd8bd5e659506ff96590fede8e3d058'
     OR md5(pg_get_functiondef('public.period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text)'::regprocedure)) <> '13b8e09e80dbc93703db6dbcbb5daaa5'
     OR md5(pg_get_functiondef('public.period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text,date,date,text,text)'::regprocedure)) <> '58cfc6c837d631cf52c426c2eb521ff0' THEN
    RAISE EXCEPTION 'Reviewed function definitions changed; stop and re-review';
  END IF;
  IF NOT has_function_privilege('authenticated','eba_private.hub_is_active()','EXECUTE')
     OR NOT has_function_privilege('authenticated','eba_private.can_review_approvals()','EXECUTE')
     OR has_function_privilege('anon','eba_private.can_review_approvals()','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text,date,date,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Existing helper/RPC privileges changed; stop and re-review';
  END IF;
END
$preflight$;

-- RLS does not restrict TRUNCATE; normal Calendar actions need CRUD only.
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN
ON TABLE public.personal_calendar_entries FROM authenticated;

-- Keep SECURITY INVOKER, search path, ACL, existing JWT-domain and manager-role gates.
-- The existing verified active-account helper also checks the live Auth user's
-- confirmed email, company domain, deletion and current ban state.
CREATE OR REPLACE FUNCTION eba_private.can_review_approvals()
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO ''
AS $function$
  SELECT eba_private.hub_is_active()
    AND coalesce(lower(auth.jwt() ->> 'email') ~ '^[^@]+@enibrand[.]com$', false)
    AND EXISTS (
      SELECT 1 FROM public.staff_memberships
      WHERE user_id=(SELECT auth.uid()) AND status='active' AND role IN ('ceo','admin')
    );
$function$;

-- The published app calls the 13-argument management-gated overload. Retain the
-- legacy function definition and data but close its direct authenticated API grant.
REVOKE EXECUTE ON FUNCTION public.period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text)
FROM authenticated;

DO $verify$
BEGIN
  IF has_table_privilege('authenticated','public.personal_calendar_entries','TRUNCATE')
     OR has_table_privilege('authenticated','public.personal_calendar_entries','TRIGGER')
     OR has_table_privilege('authenticated','public.personal_calendar_entries','REFERENCES')
     OR has_table_privilege('authenticated','public.personal_calendar_entries','MAINTAIN')
     OR NOT (has_table_privilege('authenticated','public.personal_calendar_entries','SELECT')
          AND has_table_privilege('authenticated','public.personal_calendar_entries','INSERT')
          AND has_table_privilege('authenticated','public.personal_calendar_entries','UPDATE')
          AND has_table_privilege('authenticated','public.personal_calendar_entries','DELETE'))
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.personal_calendar_entries'::regclass)
     OR has_function_privilege('authenticated','public.period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text)','EXECUTE')
     OR has_function_privilege('anon','public.period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.period_recognition_nominate(text,date,date,uuid[],text,text,text,text,text,date,date,text,text)','EXECUTE')
     OR NOT has_function_privilege('authenticated','eba_private.can_review_approvals()','EXECUTE')
     OR has_function_privilege('anon','eba_private.can_review_approvals()','EXECUTE')
     OR (SELECT prosecdef FROM pg_proc WHERE oid='eba_private.can_review_approvals()'::regprocedure) THEN
    RAISE EXCEPTION 'Phase 1 verification failed: transaction rolled back';
  END IF;
END
$verify$;
COMMIT;
