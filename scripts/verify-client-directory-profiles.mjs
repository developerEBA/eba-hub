import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const sql = read("../supabase/migrations/20270101173748_client_directory_profiles.sql");
test("structured profiles preserve existing grants and keep client assets private", async () => {
  const db = await PGlite.create();
  const admin="00000000-0000-4000-8000-000000000001", ceo="00000000-0000-4000-8000-000000000002",
    hod="00000000-0000-4000-8000-000000000003", staff="00000000-0000-4000-8000-000000000004", inactive="00000000-0000-4000-8000-000000000005",
    personal="00000000-0000-4000-8000-000000000011", company="00000000-0000-4000-8000-000000000012",
    privateRecord="00000000-0000-4000-8000-000000000013";
  try {
    await db.exec(`
      create role anon; create role authenticated; create schema auth; create schema eba_private;
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
      grant usage on schema auth,eba_private to authenticated,anon;
      create table public.staff_memberships(user_id uuid primary key, role text,status text);
      create table public.staff_department_assignments(user_id uuid,department text);
      insert into public.staff_memberships values ('${admin}','admin','active'),('${ceo}','ceo','active'),('${hod}','hod','active'),('${staff}','staff','active'),('${inactive}','hod','inactive');
      create table public.client_directory(id uuid primary key default gen_random_uuid(),name text not null,primary_contact text,deleted_at timestamptz,contacts jsonb not null default '[]',social_handles jsonb not null default '[]');
      create table public.client_reference_grants(client_id uuid,user_id uuid,department text,can_edit boolean);
      create table public.client_reference_assets(id uuid primary key, client_id uuid references public.client_directory(id), asset_type text not null check(asset_type in ('logo','background','brand_guide','brand_asset','media_kit','portfolio','reference')),content_type text,created_at timestamptz default now());
      create function eba_private.connect_is_active(person uuid) returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.staff_memberships where user_id=person and status='active')$$;
      create function eba_private.client_reference_manage() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.staff_memberships where user_id=auth.uid() and role in ('admin','ceo') and status='active')$$;
      create function eba_private.client_reference_can_read(p_client uuid) returns boolean language sql stable security definer set search_path='' as $$select eba_private.client_reference_manage() or (eba_private.connect_is_active(auth.uid()) and exists(select 1 from public.client_reference_grants g where g.client_id=p_client and (g.user_id=auth.uid() or exists(select 1 from public.staff_department_assignments d where d.user_id=auth.uid() and d.department=g.department))))$$;
      create function eba_private.client_reference_can_edit(p_client uuid) returns boolean language sql stable security definer set search_path='' as $$select eba_private.client_reference_manage() or (eba_private.connect_is_active(auth.uid()) and exists(select 1 from public.client_reference_grants g where g.client_id=p_client and g.can_edit and (g.user_id=auth.uid() or exists(select 1 from public.staff_department_assignments d where d.user_id=auth.uid() and d.department=g.department))))$$;
      alter table public.client_directory enable row level security;
      alter table public.client_reference_assets enable row level security;
      grant select on public.client_directory,public.client_reference_assets to authenticated;
      grant update(name),insert(name) on public.client_directory to authenticated;
      create policy read_client on public.client_directory for select to authenticated using(deleted_at is null and eba_private.client_reference_can_read(id));
      create policy edit_client on public.client_directory for update to authenticated using(deleted_at is null and eba_private.client_reference_can_edit(id)) with check(deleted_at is null and eba_private.client_reference_can_edit(id));
      create policy insert_client on public.client_directory for insert to authenticated with check(eba_private.client_reference_manage());
      create policy read_asset on public.client_reference_assets for select to authenticated using(eba_private.client_reference_can_read(client_id));
      insert into public.client_directory(id,name) values ('${privateRecord}','Existing private client');
    `);
    await db.exec(sql);
    await db.exec(`
      insert into public.client_directory(id,name,client_type,client_status,founder,hod_visible) values
       ('${personal}','Sample artist','personal','active','Sample founder',true),('${company}','Sample agency','company','inactive',null,true);
      insert into public.client_reference_assets values ('00000000-0000-4000-8000-000000000021','${personal}','photo','image/png',now());
      insert into public.client_reference_assets values ('00000000-0000-4000-8000-000000000022','${personal}','brand_guide','application/pdf',now());
    `);
    const role = async (id, dbRole="authenticated") => {await db.exec("reset role");await db.query("select set_config('app.uid',$1,false)",[id]);await db.exec("set role "+dbRole);};
    const search=async(q="",type="",status="")=>(await db.query("select * from public.search_client_directory_profiles($1,$2,$3,0)",[q,type,status])).rows;
    await role(admin); assert.equal((await search()).length,3); assert.equal((await search("founder","personal","active"))[0].avatar_id,"00000000-0000-4000-8000-000000000021");
    await db.query("update public.client_directory set brand_colours='#184A35' where id=$1",[personal]);
    await role(ceo); assert.equal((await search()).length,3); assert.equal((await search("","company","inactive")).length,1);
    await role(hod); assert.equal((await search()).length,2); assert.equal((await db.query("select count(*)::int as n from public.client_reference_assets")).rows[0].n,2);
    assert.equal((await db.query("update public.client_directory set brand_fonts='Something' where id=$1 returning id",[personal])).rows.length,0);
    await role(staff); assert.equal((await search()).length,0);
    await role(inactive); assert.equal((await search()).length,0);
    await role("", "anon"); await assert.rejects(search(),/permission denied/);
    await db.exec("reset role");
    await db.exec(`insert into public.client_reference_grants values ('${privateRecord}','${hod}',null,true);`);
    await role(hod); assert.equal((await search()).length,3);
    assert.equal((await db.query("update public.client_directory set brand_fonts='Inter' where id=$1 returning id",[privateRecord])).rows.length,1);
    await assert.rejects(db.query("update public.client_directory set hod_visible=true where id=$1",[privateRecord]),/Management controls HOD visibility/);
    await db.exec("reset role");
    assert.equal((await db.query("select client_type,hod_visible from public.client_directory where id=$1",[privateRecord])).rows[0].hod_visible,false);
    await role(admin); await db.query("update public.client_directory set hod_visible=false,client_status='archived' where id=$1",[personal]);
    await role(hod); assert.equal((await search("","personal","archived")).length,0);
  } finally { await db.close(); }
});

test("client pages group directory types, retain database-backed forms and keep media links explicit", () => {
  const workspace=read("../src/app/dashboard/clients/client-workspace.tsx");
  const actions=read("../src/app/dashboard/clients/actions.ts");
  const form=read("../src/app/dashboard/clients/client-form.tsx");
  assert.match(workspace,/search_client_directory_profiles/);
  assert.match(workspace,/clientTypes/);
  assert.match(workspace,/ClientAssetUpload/);
  assert.match(workspace,/record\.founder/);
  assert.match(form,/name="hod_visible"/);
  assert.match(form,/Name|Client or organization name/);
  assert.match(actions,/form\.has\("hod_visibility_present"\)/);
  assert.match(actions,/validateUploadContent/);
  assert.doesNotMatch(workspace,/createSignedUrl|service_role/);
  assert.match(sql,/security invoker/);
  assert.match(sql,/revoke all on function public\.search_client_directory_profiles/);
});

test("actual client workspace renders distinct role controls and private directory sections", async () => {
  const ts = (await import("typescript")).default;
  const { createRequire } = await import("node:module");
  const { default: React } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const require = createRequire(import.meta.url);
  const { jsx } = require("react/jsx-runtime");
  const id = "00000000-0000-4000-8000-000000000101";
  const brand = {id, name:"Sample Personal Brand",primary_contact:null,client_type:"personal",client_status:"active",avatar_id:null, founder:null,email:null,phone:null,website:null,notes:null,contacts:[],social_handles:[],public_links:[],brand_instructions:"",brand_dos_donts:"",servicing_notes:"",brand_colours:null,brand_fonts:null,services:null,assigned_team:null,hod_visible:true};
  const company={...brand,id:"00000000-0000-4000-8000-000000000102",name:"Sample Company",client_type:"company"};
  const runtimeModule = {exports:{}};
  let role="Admin", calls=[];
  const client={
    rpc(name,args){calls.push([name,args]);return Promise.resolve({data:name==="search_client_directory_profiles"?[brand,company]:name==="client_reference_permissions"?{can_edit:false}:[],error:null})},
    from(table){ const chain={select(){return chain},eq(){return chain},order(){return chain},limit(){return chain},maybeSingle(){return Promise.resolve({data:brand,error:null})},then(resolve){return Promise.resolve({data:[],error:null}).then(resolve)}};calls.push([table]);return chain;}
  };
  const source=read("../src/app/dashboard/clients/client-workspace.tsx")+"\nexport { Workspace };";
  const out=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
  const dirModule={exports:{}};
  const dirOut=ts.transpileModule(read("../src/app/dashboard/clients/directory.ts"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  new Function("require","module","exports",dirOut)(require,dirModule,dirModule.exports);
  const hrefString=(href)=>typeof href==="string"?href:href.pathname+"?"+new URLSearchParams(Object.entries(href.query??{}).filter(([,v])=>v!==undefined));
  const htmlComponent=({children,href,...props})=>jsx("a",{...props,href:hrefString(href),children});
  const fakeRequire=(name)=>{
    if(name==="next/link")return {__esModule:true,default:htmlComponent};
    if(name==="next/image")return {__esModule:true,default:({unoptimized,...p})=>{void unoptimized;return jsx("img",p);}};
    if(name==="next/navigation")return {notFound(){throw Error("not found")},redirect(){throw Error("redirect")}};
    if(name==="../access")return {requireOverviewAccess:async()=>({role,client})};
    if(name==="../dashboard-shell")return {DashboardShell:({children})=>jsx("main",{children})};
    if(name==="../navigation")return {DashboardIcon:()=>null};
    if(name==="../loading")return {__esModule:true,default:()=>null};
    if(name==="./directory")return dirModule.exports;
    if(name==="./client-form")return {ClientForm:()=>jsx("div",{children:"Edit form fixture"})};
    if(name==="./delete-client-form")return {DeleteClientForm:()=>jsx("button",{children:"Delete client"}),ClientFileCleanupForm:()=>null};
    if(name==="./client-asset-upload")return {ClientAssetUpload:()=>jsx("button",{children:"Upload asset"})};
    if(name==="./client-reference-access")return {ClientReferenceAccess:()=>jsx("div",{children:"Access controls"})};
    if(name==="../../client-conversation/conversation")return {ClientConversation:()=>null};
    return require(name);
  };
  new Function("require","module","exports",out)(fakeRequire,runtimeModule,runtimeModule.exports);
  const render=async(params={})=>renderToStaticMarkup(await runtimeModule.exports.Workspace({id,searchParams:Promise.resolve(params)}));
  const admin=await render();
  const filtered=await render({q:"sample",type:"personal",status:"active"});
  assert.match(filtered,/class="eba-client-directory__search-field"><input[^>]*aria-label="Search clients"[^>]*value="sample"[^>]*><button/);
  assert.match(filtered,/class="eba-client-directory__filter-actions"><button[^>]*>Apply filters<\/button><a[^>]*>Clear filters<\/a>/);
  assert.doesNotMatch(admin,/Clear filters/);
  assert.match(read("../src/app/dashboard/dashboard.css"),/\.eba-dashboard \.eba-client-workspace \.eba-client-workspace__tabs\s*\{[^}]*flex-wrap:\s*wrap;[^}]*gap:\s*\.45rem;/s);
  for(const label of ["Personal brands","Company brands","Founder","Contact &amp; online presence","Brand identity","Team &amp; servicing","Add client","Edit details","Delete client"])assert.ok(admin.includes(label),label);
  role="CEO"; const ceo=await render(); assert.ok(ceo.includes("Internal access"));assert.ok(!ceo.includes("Delete client"));
  role="HOD";const hod=await render({type:"personal",status:"active"});assert.ok(hod.includes("Brand assets"));assert.ok(!hod.includes("Add client"));assert.ok(!hod.includes("Edit details"));assert.ok(!hod.includes("Internal access"));assert.ok(!hod.includes("Delete client"));
  const hAssets=await render({tab:"assets"});assert.ok(hAssets.includes("No brand assets uploaded yet."));assert.ok(!hAssets.includes("Upload asset"));
  role="Admin";const aAssets=await render({tab:"assets"});assert.ok(aAssets.includes("Upload asset"));assert.ok(aAssets.includes("Media and approved links"));
  assert.ok(calls.some(([name,args])=>name==="search_client_directory_profiles"&&args.p_type==="personal"&&args.p_status==="active"));
  assert.ok(React);
});
