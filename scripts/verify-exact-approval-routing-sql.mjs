import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const read = name => readFileSync(new URL("../supabase/migrations/"+name,import.meta.url),"utf8");
const prior = read("20261218000400_hod_overview_scopes.sql");
const oldDecision = prior.slice(prior.indexOf("create or replace function eba_private.decide_approval("),prior.indexOf("revoke all on function eba_private.decide_approval"));
const oldHod = prior.slice(prior.indexOf("create or replace function eba_private.hod_approval_recipient_allowed("),prior.indexOf("revoke all on function eba_private.hod_approval_recipient_allowed"));
const feedback = read("20261228134303_approval_reviewer_feedback.sql");
const migration = read("20261228183503_exact_approval_routing.sql");
const u=n=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const [employee,otherEmployee,hod,otherHod,admin,otherAdmin,ceo,disabled]=[1,2,3,4,5,6,7,8].map(u);
const modulePath=process.env.PGLITE_MODULE;
test("exact routing migration: role matrix, no direct bypass, legacy read/decide, notification and feedback", {skip:!modulePath},async()=>{
 const {PGlite}=await import(pathToFileURL(modulePath).href);
 const db=await PGlite.create();
 const scalar=async sql=>Object.values((await db.query(sql)).rows[0])[0];
 const act=async person=>db.exec(`reset role;set role authenticated;select set_config('test.uid','${person}',false)`);
 const reset=()=>db.exec("reset role");
 const submit=(id,person,target,department="development",type="development_website",extra="")=>`insert into public.approval_requests(id,requester_id,assigned_reviewer_id,request_type,department${extra?",routing_version":""}) values('${id}','${person}',${target?"'"+target+"'":"null"},'${type}','${department}'${extra?","+extra:""})`;
 const decide=(id)=>`select public.decide_approval('${id}','approved',null)`;
 const withFeedback=(id)=>`select public.decide_approval_with_feedback('${id}','approved',null,'${u(1000)}','${"a".repeat(64)}','[]'::jsonb)`;
 const pendingUsers=async id=>{await reset();return (await db.query(`select recipient_id from public.hub_notifications where approval_id='${id}' order by recipient_id`)).rows.map(x=>x.recipient_id)};
 try {
 await db.exec(`
 create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema storage;create schema eba_private;
 grant usage on schema auth,storage,eba_private to authenticated,anon,service_role;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz default now(),deleted_at timestamptz,banned_until timestamptz,raw_user_meta_data jsonb default '{}');
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
 create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('email','qa@enibrand.com') $$;
 create table public.staff_memberships(user_id uuid primary key,role text,status text);
 create table public.staff_department_assignments(user_id uuid,department text);
 create table public.connect_profiles(user_id uuid primary key,display_name text);
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 insert into storage.buckets values ('approval-request-files','approval-request-files',false,10485760,array['image/png','image/jpeg','image/webp','application/pdf','text/plain','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
 create table storage.objects(id uuid default gen_random_uuid() primary key,bucket_id text,name text,metadata jsonb);
 alter table storage.objects enable row level security;grant select on storage.objects to authenticated;
 create table public.approval_requests(id uuid primary key,requester_id uuid references auth.users(id),assigned_reviewer_id uuid references auth.users(id),status text default 'pending',request_type text,department text,submitted_at timestamptz default now(),reviewer_id uuid references auth.users(id),reviewer_email text,decided_at timestamptz,decision_note text,attachment_names text[] default '{}',constraint approval_requests_request_type_check check(request_type in('graphics','marketing','website','leave','sick','absence')),check(status<>'changes_requested' or nullif(btrim(decision_note),'') is not null));
 alter table public.approval_requests enable row level security;
 grant select on public.approval_requests to authenticated;
 grant insert(id,requester_id,assigned_reviewer_id,request_type,department,attachment_names,status) on public.approval_requests to authenticated;
 create table public.hub_notifications(recipient_id uuid,approval_id uuid,unique(recipient_id,approval_id));
 create function eba_private.connect_is_active(person uuid) returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.staff_memberships m join auth.users u on u.id=m.user_id where m.user_id=person and m.status='active' and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))$$;
 create function eba_private.can_review_approvals() returns boolean language sql stable security definer set search_path='' as $$select eba_private.connect_is_active(auth.uid()) and exists(select 1 from public.staff_memberships m where m.user_id=auth.uid() and m.role in('admin','ceo'))$$;
 create function eba_private.hod_dashboard_member(person uuid) returns boolean language sql stable security definer set search_path='' as $$select person=auth.uid() and eba_private.connect_is_active(person) and exists(select 1 from public.staff_memberships m where m.user_id=person and m.role='hod')$$;
 ${oldHod}
 create function eba_private.hod_can_review_approval(person uuid,request_id uuid) returns boolean language sql stable security definer set search_path='' as $$select person=auth.uid() and eba_private.hod_approval_recipient_allowed(person,request_id)$$;
 create policy visible on public.approval_requests for select to authenticated using ((requester_id=auth.uid() and eba_private.connect_is_active(auth.uid())) or eba_private.can_review_approvals() or eba_private.hod_can_review_approval(auth.uid(),id));
 create policy "Active employees submit requests for themselves" on public.approval_requests for insert to authenticated with check(requester_id=auth.uid());
 create policy "HODs submit requests for themselves" on public.approval_requests for insert to authenticated with check(requester_id=auth.uid());
 ${oldDecision}
 create function public.decide_approval(request_id uuid,decision text,note text) returns text language sql set search_path='' as $$select eba_private.decide_approval(request_id,decision,note)$$;
 create function eba_private.notify_request_decision() returns trigger language plpgsql security definer set search_path='' as $$begin if old.status='pending' and new.status<>'pending' then insert into public.hub_notifications values(new.requester_id,new.id) on conflict do nothing;end if;return new;end$$;
 create trigger notify_request_decision after update of status on public.approval_requests for each row execute function eba_private.notify_request_decision();
 insert into auth.users(id,email) values ${[employee,otherEmployee,hod,otherHod,admin,otherAdmin,ceo,disabled].map((id,i)=>`('${id}','qa${i}@enibrand.com')`).join(",")};
 insert into public.staff_memberships values ('${employee}','staff','active'),('${otherEmployee}','staff','active'),('${hod}','hod','active'),('${otherHod}','hod','active'),('${admin}','admin','active'),('${otherAdmin}','admin','active'),('${ceo}','ceo','active'),('${disabled}','ceo','inactive');
 insert into public.staff_department_assignments values ('${employee}','development'),('${otherEmployee}','graphics'),('${hod}','development'),('${otherHod}','graphics');
 insert into public.connect_profiles values ('${ceo}','QA CEO'),('${admin}','QA Admin'),('${hod}','QA HOD');
 ${submit(u(90),employee,null,"development","website")};
 ${submit(u(91),employee,hod,"development","sick")};
 `);
 await db.exec(feedback);
 await db.exec(migration);
 await db.exec(`create trigger notify_pending_approval after insert or update of status on public.approval_requests for each row execute function eba_private.notify_pending_approval();
 create trigger notify_assigned_hod_reviewer after insert on public.approval_requests for each row execute function eba_private.notify_assigned_hod_reviewer();`);
 assert.equal(await scalar("select count(*) from public.approval_requests where routing_version=0"),2);
 assert.equal(await scalar("select has_function_privilege('anon','public.approval_reviewers(text)','EXECUTE')"),false);
 let n=100;
 for(const [person,allowed] of [[employee,[hod,admin,otherAdmin,ceo]],[hod,[admin,otherAdmin,ceo]],[admin,[ceo]],[ceo,[]],[disabled,[]],[otherEmployee,[]]]){
   await act(person);
   const candidates=(await db.query("select id from public.approval_reviewers('development')")).rows.map(x=>x.id).sort();
   assert.deepEqual(candidates,[...allowed].sort());
   for(const target of [employee,otherEmployee,hod,otherHod,admin,otherAdmin,ceo,disabled,null]){
     const id=u(n++);
     const sql=submit(id,person,target);
     if(allowed.includes(target)) {await db.exec(sql);assert.deepEqual(await pendingUsers(id),[target]);await act(person);}
     else await assert.rejects(db.exec(sql),/eligible|privilege|policy/i);
   }
 }
 await act(employee);
 await assert.rejects(db.exec(submit(u(201),employee,hod,"graphics","graphics_logo")),/eligible/);
 await assert.rejects(db.exec(submit(u(202),employee,hod,"development","graphics_logo")),/eligible/);
 await assert.rejects(db.exec(submit(u(203),employee,hod,"development","website")),/eligible/);
 await assert.rejects(db.exec(submit(u(204),employee,hod,"development","other","0")),/permission denied/);
 await db.exec(submit(u(205),employee,hod));
 await db.exec(submit(u(206),employee,admin));
 await reset();
 assert.deepEqual((await db.query(`select routing_version,assigned_reviewer_role,assigned_reviewer_name from public.approval_requests where id='${u(205)}'`)).rows,[{routing_version:1,assigned_reviewer_role:"hod",assigned_reviewer_name:"QA HOD"}]);
 assert.equal(await scalar(`select eba_private.web_push_approval_visible('${otherAdmin}','${u(205)}')`),false);
 assert.equal(await scalar(`select eba_private.web_push_approval_visible('${hod}','${u(205)}')`),true);
 await act(otherAdmin);await assert.rejects(db.query(decide(u(205))),/Review access denied/);await assert.rejects(db.query(withFeedback(u(205))),/Review access denied/);
 assert.equal(await scalar(`select count(*) from public.approval_requests where id='${u(205)}'`),1,"executive oversight read retained");
 await act(ceo);await assert.rejects(db.query(decide(u(206))),/Review access denied/);
 await act(otherHod);assert.equal(await scalar(`select count(*) from public.approval_requests where id='${u(205)}'`),0);
 await act(hod);assert.ok((await scalar("select public.hod_department_approval_summary()")).items.some(x=>x.request_type==="development_website"));
 assert.equal(await scalar(withFeedback(u(205))),"saved");
 assert.deepEqual(await pendingUsers(u(205)),[employee,hod].sort());
 await act(admin);assert.equal(await scalar(decide(u(206))),"saved");
 assert.deepEqual(await pendingUsers(u(206)),[employee,admin].sort());
 await act(ceo);assert.equal(await scalar(decide(u(90))),"saved"); // historical executive decision
 await act(hod);assert.equal(await scalar(decide(u(91))),"saved"); // historical assigned leave decision
 } finally {await db.close();}
});
