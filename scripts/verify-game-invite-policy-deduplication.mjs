import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

test("Game invitation RLS redundancy: actual migration preserves rows and fails on drift", {skip:!process.env.PGLITE_MODULE}, async()=>{
  const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE).href);
  const db=await PGlite.create();
  const read=p=>readFileSync(new URL("../supabase/"+p,import.meta.url),"utf8");
  const migrate=read("migrations/20261228233433_game_invite_policy_deduplication.sql");
  const id=i=>"00000000-0000-4000-8000-"+String(i).padStart(12,"0");
  const fixture=`
create role authenticated;create role anon;
create schema auth; create schema eba_private;
grant usage on schema auth,eba_private to authenticated,anon;
create function auth.uid() returns uuid stable language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.staff_memberships(user_id uuid primary key,role text,status text);
grant select on public.staff_memberships to authenticated;
-- Synthetic actor helper prerequisites; games_access body is exact hosted SQL.
create function eba_private.connect_is_active(uuid) returns boolean stable language sql as $$select exists(select 1 from public.staff_memberships where user_id=$1 and status='active')$$;
create function eba_private.hod_dashboard_member(uuid) returns boolean stable language sql as $$select exists(select 1 from public.staff_memberships where user_id=$1 and role='hod' and status='active')$$;
CREATE FUNCTION public.games_access()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select eba_private.connect_is_active((select auth.uid()))
    and exists(select 1 from public.staff_memberships m where m.user_id=(select auth.uid())
      and m.status='active' and m.role in('ceo','admin','hod','staff')
      and (m.role<>'hod' or eba_private.hod_dashboard_member(m.user_id)));
$function$;
create table public.game_invites(id integer primary key,user_id uuid,invited_by uuid);
alter table public.game_invites enable row level security;
grant select on public.game_invites to authenticated;
create policy "Host and recipient read own game invitations" on public.game_invites for select to authenticated
using (games_access() and (user_id=(select auth.uid()) or invited_by=(select auth.uid())));
create policy "Invite recipients only" on public.game_invites for select to authenticated
using ((select games_access()) and user_id=(select auth.uid()));
insert into public.staff_memberships values ('${id(1)}','ceo','active'),('${id(2)}','admin','active'),('${id(3)}','hod','active'),('${id(4)}','staff','active'),('${id(5)}','staff','inactive');
`;
  try {
    await db.exec(fixture);
    // Cartesian product including absent host/recipient, inactive, unknown ids.
    let counter=0;
    for(const user of [null,...Array.from({length:6},(_,i)=>id(i+1))])
      for(const host of [null,...Array.from({length:6},(_,i)=>id(i+1))])
        await db.query("insert into public.game_invites values($1,$2,$3)",[++counter,user,host]);
    const visibility=async()=>{
      const result=[];
      await db.exec("set role authenticated");
      for(const actor of ["",...Array.from({length:6},(_,i)=>id(i+1))]){
        await db.query("select set_config('request.jwt.claim.sub',$1,false)",[actor]);
        const visible=(await db.query("select id from game_invites order by id")).rows.map(r=>r.id);
        result.push(visible);
      }
      await db.exec("reset role");
      return result;
    };
    const baseline=await visibility();
    assert(baseline[1].length>0);
    assert.deepEqual(baseline[0],[]);
    assert.deepEqual(baseline[5],[]);
    assert.deepEqual(baseline[6],[]);
    // Negative drift preflight: same policy name, wrong predicate.
    await db.exec('alter policy "Invite recipients only" on game_invites using (true)');
    await assert.rejects(db.exec(migrate),/baseline differs/);
    await db.exec("rollback");
    await db.exec('alter policy "Invite recipients only" on game_invites using ((select games_access()) and user_id=(select auth.uid()))');
    await db.exec(migrate);
    assert.deepEqual(await visibility(),baseline);
    const result=await db.query("select polname from pg_policy where polrelid='public.game_invites'::regclass");
    assert.deepEqual(result.rows,[{polname:"Host and recipient read own game invitations"}]);
    const proof=(await db.query(`with cases as (select g,r,h from (values (true),(false),(null::boolean)) a(g)
      cross join (values (true),(false),(null::boolean)) b(r) cross join (values (true),(false),(null::boolean)) c(h))
      select count(*)::integer n,count(*) filter(where ((g and (r or h)) or (g and r)) is distinct from (g and (r or h)))::integer unequal from cases`)).rows[0];
    assert.deepEqual(proof,{n:27,unequal:0});
    await db.exec(read("checks/game_invite_policy_deduplication_verification.sql"));
  } finally {await db.close();}
});
