-- Phase 2A: future grants, unchanged RLS predicates, duplicate index.
-- Existing table/function grants, roles, bucket settings and data are preserved.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

DO $preflight$
DECLARE bad_count integer;
BEGIN
 SELECT count(*) INTO bad_count
 FROM (VALUES
('approval_requests','Active employees read only their own approval requests','SELECT','((requester_id = auth.uid()) AND eba_private.employee_request_member(auth.uid(), department))',NULL),
('approval_requests','Active employees submit requests for themselves','INSERT',NULL,'((requester_id = auth.uid()) AND (reviewer_id IS NULL) AND (reviewer_email IS NULL) AND (decided_at IS NULL) AND (decision_note IS NULL) AND (status = ''pending''::text) AND ((assigned_reviewer_id IS NULL) OR ((request_type = ANY (ARRAY[''leave''::text, ''sick''::text, ''absence''::text])) AND eba_private.approval_hod_reviewer_allowed(auth.uid(), department, assigned_reviewer_id))) AND eba_private.employee_request_member(auth.uid(), department))'),
('approval_requests','Assigned HODs read explicitly routed approval requests','SELECT','eba_private.hod_can_review_approval(auth.uid(), id)',NULL),
('approval_requests','HODs read only their own submitted requests','SELECT','((requester_id = auth.uid()) AND eba_private.hod_dashboard_member(auth.uid()))',NULL),
('approval_requests','HODs submit requests for themselves','INSERT',NULL,'((requester_id = auth.uid()) AND (assigned_reviewer_id IS NULL) AND (reviewer_id IS NULL) AND (reviewer_email IS NULL) AND (decided_at IS NULL) AND (decision_note IS NULL) AND (status = ''pending''::text) AND eba_private.hod_in_department(auth.uid(), department))'),
('client_reference_assets','Authorized editors add client reference assets','INSERT',NULL,'(eba_private.client_reference_can_edit(client_id) AND (created_by = auth.uid()))'),
('connect_profiles','Joined members read active profiles','SELECT','(( SELECT eba_private.connect_has_joined(auth.uid()) AS connect_has_joined) AND eba_private.connect_has_joined(user_id))',NULL),
('department_plans','Assigned HODs read submitted department plans','SELECT','((status = ''submitted''::text) AND eba_private.hod_in_department(auth.uid(), department))',NULL),
('department_plans','Employees read only their department plan drafts and submission','SELECT','((created_by = auth.uid()) AND eba_private.employee_plan_in_department(auth.uid(), department))',NULL),
('department_plans','HOD authors read their assigned department drafts','SELECT','((status = ''draft''::text) AND (created_by = auth.uid()) AND eba_private.hod_in_department(auth.uid(), department))',NULL),
('hub_notifications','HODs mark assigned approval notifications read','UPDATE','((recipient_id = auth.uid()) AND (approval_id IS NOT NULL) AND eba_private.hod_can_review_approval(auth.uid(), approval_id))','((recipient_id = auth.uid()) AND (read_at IS NOT NULL) AND (approval_id IS NOT NULL) AND eba_private.hod_can_review_approval(auth.uid(), approval_id))'),
('hub_notifications','HODs mark own approval decision notifications read','UPDATE','((recipient_id = auth.uid()) AND (approval_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM approval_requests r
  WHERE ((r.id = hub_notifications.approval_id) AND (r.requester_id = auth.uid()) AND (r.status = ANY (ARRAY[''approved''::text, ''rejected''::text, ''changes_requested''::text])) AND eba_private.hod_in_department(auth.uid(), r.department)))))','((recipient_id = auth.uid()) AND (read_at IS NOT NULL) AND (approval_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM approval_requests r
  WHERE ((r.id = hub_notifications.approval_id) AND (r.requester_id = auth.uid()) AND (r.status = ANY (ARRAY[''approved''::text, ''rejected''::text, ''changes_requested''::text])) AND eba_private.hod_in_department(auth.uid(), r.department)))))'),
('hub_notifications','HODs read assigned approval notifications','SELECT','((recipient_id = auth.uid()) AND (approval_id IS NOT NULL) AND eba_private.hod_can_review_approval(auth.uid(), approval_id))',NULL),
('hub_notifications','HODs read own approval decision notifications','SELECT','((recipient_id = auth.uid()) AND (approval_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM approval_requests r
  WHERE ((r.id = hub_notifications.approval_id) AND (r.requester_id = auth.uid()) AND (r.status = ANY (ARRAY[''approved''::text, ''rejected''::text, ''changes_requested''::text])) AND eba_private.hod_in_department(auth.uid(), r.department)))))',NULL),
('period_recognition_results','Active HODs read published recognition results','SELECT','eba_private.hod_dashboard_member(auth.uid())',NULL),
('personal_calendar_entries','People manage only their private Calendar entries','ALL','((owner_id = auth.uid()) AND eba_private.personal_calendar_owner_member(auth.uid()))','((owner_id = auth.uid()) AND eba_private.personal_calendar_owner_member(auth.uid()))')
 ) AS expected(tablename,policyname,cmd,qual,with_check)
 LEFT JOIN pg_policies p ON p.schemaname='public' AND p.tablename=expected.tablename AND p.policyname=expected.policyname
 WHERE p.policyname IS NULL OR p.cmd IS DISTINCT FROM expected.cmd OR p.roles IS DISTINCT FROM ARRAY['authenticated']::name[]
   OR p.permissive IS DISTINCT FROM 'PERMISSIVE' OR p.qual IS DISTINCT FROM expected.qual OR p.with_check IS DISTINCT FROM expected.with_check;
 IF bad_count<>0 THEN RAISE EXCEPTION 'Reviewed RLS policy definitions changed; stop and re-review'; END IF;
 IF pg_get_indexdef(to_regclass('public.employee_project_task_completion_events_assignment_idx')) IS DISTINCT FROM 'CREATE INDEX employee_project_task_completion_events_assignment_idx ON public.employee_project_task_completion_events USING btree (task_id, employee_id, assignment_version, reported_at DESC)'
 OR pg_get_indexdef(to_regclass('public.employee_project_task_completion_events_latest_idx')) IS DISTINCT FROM 'CREATE INDEX employee_project_task_completion_events_latest_idx ON public.employee_project_task_completion_events USING btree (task_id, employee_id, assignment_version, reported_at DESC)'
 OR EXISTS(SELECT 1 FROM pg_constraint WHERE conindid=to_regclass('public.employee_project_task_completion_events_latest_idx'))
 OR EXISTS(SELECT 1 FROM pg_depend WHERE refclassid='pg_class'::regclass AND refobjid=to_regclass('public.employee_project_task_completion_events_latest_idx'))
 OR NOT EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.employee_project_task_completion_events_assignment_idx') AND indisvalid AND indisready)
 OR NOT EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.employee_project_task_completion_events_latest_idx') AND indisvalid AND indisready AND NOT indisprimary AND NOT indisunique AND NOT indisreplident AND NOT indisclustered)
 THEN RAISE EXCEPTION 'Duplicate index preflight failed; stop without dropping'; END IF;
END $preflight$;

-- These only affect FUTURE postgres-owned objects. Keep existing object ACLs and
-- service_role schema defaults; future migrations must explicitly grant access.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;
-- Standard PG PUBLIC function EXECUTE default is global, not schema-specific.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Same table, command, roles, predicates and WITH CHECK conditions. Only
-- cache the stable auth.uid() value per statement rather than per row.
ALTER POLICY "Active employees read only their own approval requests" ON public."approval_requests" USING (((requester_id = (SELECT auth.uid())) AND eba_private.employee_request_member((SELECT auth.uid()), department)));

ALTER POLICY "Active employees submit requests for themselves" ON public."approval_requests" WITH CHECK (((requester_id = (SELECT auth.uid())) AND (reviewer_id IS NULL) AND (reviewer_email IS NULL) AND (decided_at IS NULL) AND (decision_note IS NULL) AND (status = 'pending'::text) AND ((assigned_reviewer_id IS NULL) OR ((request_type = ANY (ARRAY['leave'::text, 'sick'::text, 'absence'::text])) AND eba_private.approval_hod_reviewer_allowed((SELECT auth.uid()), department, assigned_reviewer_id))) AND eba_private.employee_request_member((SELECT auth.uid()), department)));

ALTER POLICY "Assigned HODs read explicitly routed approval requests" ON public."approval_requests" USING (eba_private.hod_can_review_approval((SELECT auth.uid()), id));

ALTER POLICY "HODs read only their own submitted requests" ON public."approval_requests" USING (((requester_id = (SELECT auth.uid())) AND eba_private.hod_dashboard_member((SELECT auth.uid()))));

ALTER POLICY "HODs submit requests for themselves" ON public."approval_requests" WITH CHECK (((requester_id = (SELECT auth.uid())) AND (assigned_reviewer_id IS NULL) AND (reviewer_id IS NULL) AND (reviewer_email IS NULL) AND (decided_at IS NULL) AND (decision_note IS NULL) AND (status = 'pending'::text) AND eba_private.hod_in_department((SELECT auth.uid()), department)));

ALTER POLICY "Authorized editors add client reference assets" ON public."client_reference_assets" WITH CHECK ((eba_private.client_reference_can_edit(client_id) AND (created_by = (SELECT auth.uid()))));

ALTER POLICY "Joined members read active profiles" ON public."connect_profiles" USING ((( SELECT eba_private.connect_has_joined((SELECT auth.uid())) AS connect_has_joined) AND eba_private.connect_has_joined(user_id)));

ALTER POLICY "Assigned HODs read submitted department plans" ON public."department_plans" USING (((status = 'submitted'::text) AND eba_private.hod_in_department((SELECT auth.uid()), department)));

ALTER POLICY "Employees read only their department plan drafts and submission" ON public."department_plans" USING (((created_by = (SELECT auth.uid())) AND eba_private.employee_plan_in_department((SELECT auth.uid()), department)));

ALTER POLICY "HOD authors read their assigned department drafts" ON public."department_plans" USING (((status = 'draft'::text) AND (created_by = (SELECT auth.uid())) AND eba_private.hod_in_department((SELECT auth.uid()), department)));

ALTER POLICY "HODs mark assigned approval notifications read" ON public."hub_notifications" USING (((recipient_id = (SELECT auth.uid())) AND (approval_id IS NOT NULL) AND eba_private.hod_can_review_approval((SELECT auth.uid()), approval_id))) WITH CHECK (((recipient_id = (SELECT auth.uid())) AND (read_at IS NOT NULL) AND (approval_id IS NOT NULL) AND eba_private.hod_can_review_approval((SELECT auth.uid()), approval_id)));

ALTER POLICY "HODs mark own approval decision notifications read" ON public."hub_notifications" USING (((recipient_id = (SELECT auth.uid())) AND (approval_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM approval_requests r
  WHERE ((r.id = hub_notifications.approval_id) AND (r.requester_id = (SELECT auth.uid())) AND (r.status = ANY (ARRAY['approved'::text, 'rejected'::text, 'changes_requested'::text])) AND eba_private.hod_in_department((SELECT auth.uid()), r.department)))))) WITH CHECK (((recipient_id = (SELECT auth.uid())) AND (read_at IS NOT NULL) AND (approval_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM approval_requests r
  WHERE ((r.id = hub_notifications.approval_id) AND (r.requester_id = (SELECT auth.uid())) AND (r.status = ANY (ARRAY['approved'::text, 'rejected'::text, 'changes_requested'::text])) AND eba_private.hod_in_department((SELECT auth.uid()), r.department))))));

ALTER POLICY "HODs read assigned approval notifications" ON public."hub_notifications" USING (((recipient_id = (SELECT auth.uid())) AND (approval_id IS NOT NULL) AND eba_private.hod_can_review_approval((SELECT auth.uid()), approval_id)));

ALTER POLICY "HODs read own approval decision notifications" ON public."hub_notifications" USING (((recipient_id = (SELECT auth.uid())) AND (approval_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM approval_requests r
  WHERE ((r.id = hub_notifications.approval_id) AND (r.requester_id = (SELECT auth.uid())) AND (r.status = ANY (ARRAY['approved'::text, 'rejected'::text, 'changes_requested'::text])) AND eba_private.hod_in_department((SELECT auth.uid()), r.department))))));

ALTER POLICY "Active HODs read published recognition results" ON public."period_recognition_results" USING (eba_private.hod_dashboard_member((SELECT auth.uid())));

ALTER POLICY "People manage only their private Calendar entries" ON public."personal_calendar_entries" USING (((owner_id = (SELECT auth.uid())) AND eba_private.personal_calendar_owner_member((SELECT auth.uid())))) WITH CHECK (((owner_id = (SELECT auth.uid())) AND eba_private.personal_calendar_owner_member((SELECT auth.uid()))));

-- Both indexes have the exact same columns/order; retain the one with scans.
DROP INDEX public.employee_project_task_completion_events_latest_idx;

DO $verification$
BEGIN
 IF EXISTS (
   SELECT 1 FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
   WHERE d.defaclrole='postgres'::regrole
     AND d.defaclnamespace='public'::regnamespace AND d.defaclobjtype IN ('r','S','f')
     AND a.grantee IN ('anon'::regrole,'authenticated'::regrole)
 ) THEN RAISE EXCEPTION 'Unexpected automatic application grants remain'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_default_acl d WHERE d.defaclrole='postgres'::regrole
    AND d.defaclnamespace=0 AND d.defaclobjtype='f')
 OR EXISTS (SELECT 1 FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE d.defaclrole='postgres'::regrole AND d.defaclnamespace=0 AND d.defaclobjtype='f'
    AND a.grantee=0 AND a.privilege_type='EXECUTE')
 THEN RAISE EXCEPTION 'Default PUBLIC function EXECUTE remains'; END IF;
 IF to_regclass('public.employee_project_task_completion_events_latest_idx') IS NOT NULL
 OR NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.employee_project_task_completion_events_assignment_idx') AND indisvalid AND indisready)
 THEN RAISE EXCEPTION 'Duplicate index verification failed'; END IF;
END $verification$;
COMMIT;

