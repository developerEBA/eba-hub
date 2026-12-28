// Optional local PGlite: exact Phase 2B Employee Month RPCs on synthetic
// prerequisites. No hosted connection and no Tally changes or assertions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
const read = name => readFileSync(new URL("../supabase/migrations/" + name, import.meta.url), "utf8");
const section = (text, start, end) => {
  const a=text.indexOf(start), b=text.indexOf(end,a+start.length);
  assert(a>=0 && b>a, "Expected source migration section");
  return text.slice(a,b);
};
test("current Employee Month nomination, private reviews and publication SQL", {skip:!process.env.PGLITE_MODULE}, async () => {
  const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE).href);
  const db=await PGlite.create();
  const q=async (sql,args=[]) => (await db.query(sql,args)).rows;
  try {
    await db.exec(`
create role anon;create role authenticated;create role service_role bypassrls;
create schema auth;create schema eba_private;
grant usage on schema auth,eba_private to authenticated,anon,service_role;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz,raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.staff_memberships(user_id uuid primary key,role text,status text);
create table public.staff_department_assignments(user_id uuid,department text);
`);
    await db.exec(section(read("20261217000600_employee_connect_access.sql"),"create or replace function eba_private.connect_is_active","revoke all on function eba_private.connect_is_active"));
    await db.exec(section(read("20261106000600_connect_notifications_media.sql"),"create function eba_private.hub_is_active","create policy \"Read own authorized alerts\""));
    const base=read("20261121130000_period_recognition.sql");
    await db.exec(section(base,"create table public.period_recognition_nominations","create function public.period_recognition_candidates"));
    await db.exec(section(read("20261122120000_monthly_recognition_scope.sql"),"alter table public.period_recognition_nominations","create or replace function public.period_recognition_nominate"));
    const visibility=read("20261217001100_employee_month_result_visibility.sql");
    await db.exec(section(visibility,"create or replace function eba_private.employee_recognition_member","do $$ declare definition text;"));
    await db.exec(section(read("20261227180304_eba_hub_security_phase2b_current_hod_and_recognition_guards.sql"),"CREATE OR REPLACE FUNCTION public.period_recognition_nominate","DO $verify$"));
    const uid=i=>"00000000-0000-4000-8000-"+String(i).padStart(12,"0");
    const [ceo,admin,employee,other,unverified,hod]=[1,2,3,4,5,6].map(uid);
    for (const [id,role,confirmed] of [[ceo,"ceo",true],[admin,"admin",true],[employee,"staff",true],[other,"staff",true],[unverified,"staff",false],[hod,"hod",true]]) {
      await q("insert into auth.users values($1,$2,case when $3 then now() end,null,null,jsonb_build_object('name',$2::text))",[id,role+id.slice(-2)+"@enibrand.com",confirmed]);
      await q("insert into public.staff_memberships values($1,$2,'active')",[id,role]);
    }
    await q("insert into public.staff_department_assignments values($1,'graphics')",[hod]);
    const month=(await q("select (date_trunc('month',now() at time zone 'Africa/Lagos')-interval '1 month')::date::text as closed,date_trunc('month',now() at time zone 'Africa/Lagos')::date::text as current"))[0];
    const {closed,current}=month;
    const actor=async id=>{ await db.exec("set role authenticated");await q("select set_config('request.jwt.claim.sub',$1,false)",[id]); };
    const nominate=async (award,period,candidates)=> (await q("select public.period_recognition_nominate($1,$2,$2,$3::uuid[],'work','collaboration','beneficiary','result','https://example.invalid/evidence') id",[award,period,candidates]))[0].id;
    const review=async id=>(await q("select public.period_recognition_review('employee_month',$1,$2,'impact','contribution','evidence') ok",[closed,id]))[0].ok;
    const publish=async id=>(await q("select public.period_recognition_publish('employee_month',$1,$2,'Verified result') ok",[closed,id]))[0].ok;
    await actor(employee);
    await assert.rejects(nominate("employee_month",closed,[employee]), e=>e.code==="42501");
    await actor(hod);
    await assert.rejects(nominate("employee_month",closed,[employee]), e=>e.code==="42501");
    await actor(admin);
    assert.equal(await nominate("teamwork_month",closed,[employee,other]),null);
    assert.equal(await nominate("most_improved_month",closed,[employee]),null);
    assert.equal(await nominate("employee_month",current,[employee]),null);
    assert.equal(await nominate("employee_month",closed,[unverified]),null);
    assert.equal(await nominate("employee_month",closed,[employee,other]),null);
    const nomination=await nominate("employee_month",closed,[employee]);
    assert(nomination);
    assert.equal(await nominate("employee_month",closed,[employee]),null);
    assert.equal(await publish(nomination),false);
    assert.equal(await review(nomination),true);
    await actor(ceo);
    assert.equal((await q("select count(*)::integer as n from public.period_recognition_reviews"))[0].n,0,"Admin review must remain private before CEO review");
    assert.equal(await review(null),true);
    assert.equal(await publish(nomination),false,"Disagreement blocks publication");
    assert.equal(await review(nomination),true);
    assert.equal(await publish(nomination),true);
    assert.equal(await publish(nomination),false,"Repeat publication blocked");
    assert.equal(await review(nomination),false,"Reviews immutable after publication");
    await actor(employee);
    assert.equal((await q("select count(*)::integer as n from public.period_recognition_results"))[0].n,1);
    assert.equal((await q("select count(*)::integer as n from public.period_recognition_nominations"))[0].n,0);
    assert.equal((await q("select count(*)::integer as n from public.period_recognition_reviews"))[0].n,0);
    await assert.rejects(publish(nomination), e=>e.code==="42501");
  } finally {await db.close();}
});
