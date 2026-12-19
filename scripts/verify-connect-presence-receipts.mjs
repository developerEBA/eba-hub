import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration=readFileSync('supabase/migrations/20261218002100_connect_presence_read_receipts.sql','utf8');
const preflight=readFileSync('supabase/checks/connect_presence_receipts_preflight.sql','utf8');
const verification=readFileSync('supabase/checks/connect_presence_receipts_verification.sql','utf8');

const isTrue=(value)=>value===true;
function authorize(caller,room,identity){
  if(!caller||!room||!isTrue(identity.active?.[caller])||!isTrue(identity.canRead?.[`${caller}:${room}`]))return false;
  return true;
}
function presenceRows(caller,room,views,identity){
  if(!authorize(caller,room,identity))throw Error('Conversation unavailable');
  return [...new Set(views.filter(v=>v.room===room&&v.recent&&isTrue(identity.active?.[v.user])
    &&isTrue(identity.canRead?.[`${v.user}:${room}`])).map(v=>v.user))];
}
function receiptRows(caller,room,requested,messages,reads,identity){
  if(!authorize(caller,room,identity)||!Array.isArray(requested)||requested.length>200)throw Error('Conversation unavailable');
  const ids=new Set(requested);
  return [...new Set(reads.filter(r=>ids.has(r.id)).flatMap(r=>messages.filter(m=>m.id===r.id
    &&m.room===room&&m.sender===caller&&!m.deleted&&r.user!==caller
    &&isTrue(identity.active?.[r.user])&&isTrue(identity.canRead?.[`${r.user}:${room}`])
  ).map(m=>`${m.id}:${r.user}`)))];
}

test('migration checks all helpers and required backing relations and refuses RPC replacement',()=>{
  assert.match(migration,/to_regprocedure\('eba_private\.connect_user_can_read\(uuid,uuid\)'\)/);
  assert.match(migration,/connect_conversation_presence\(uuid\)'\) is not null/);
  assert.match(migration,/connect_outgoing_read_receipts\(uuid,bigint\[\]\)'\) is not null/);
  assert.match(migration,/create function public\.connect_conversation_presence/);
  assert.match(migration,/create function public\.connect_outgoing_read_receipts/);
  assert.doesNotMatch(migration,/create or replace function public\.connect_(conversation_presence|outgoing_read_receipts)/i);
});

test('RPCs fail closed on NULL helper results and recheck active eligible recipients',()=>{
  assert.match(migration,/connect_is_active\(caller\) is not true/);
  assert.match(migration,/connect_can_read\(room\) is not true/);
  assert.match(migration,/connect_is_active\(v\.user_id\) is true/);
  assert.match(migration,/connect_user_can_read\(v\.user_id, room\) is true/);
  assert.match(migration,/connect_is_active\(r\.user_id\) is true/);
  assert.match(migration,/connect_user_can_read\(r\.user_id, room\) is true/);
});

test('anonymous callers, inactive staff, nonparticipants, and NULL access are denied',()=>{
  const identity={active:{staff:true,inactive:false,outsider:true,unknown:null},canRead:{'staff:room-a':true,'inactive:room-a':true,'outsider:room-a':false,'unknown:room-a':true}};
  assert.equal(authorize(null,'room-a',identity),false);
  assert.equal(authorize('inactive','room-a',identity),false);
  assert.equal(authorize('outsider','room-a',identity),false);
  assert.equal(authorize('unknown','room-a',identity),false);
  assert.equal(authorize('staff','room-a',identity),true);
  assert.throws(()=>presenceRows('outsider','room-a',[],identity),/unavailable/);
  assert.throws(()=>receiptRows('outsider','room-a',[],[],[],identity),/unavailable/);
});

test('presence is recent, distinct, active-in-room only and never general online',()=>{
  const identity={active:{a:true,b:true,inactive:false},canRead:{'a:r':true,'b:r':true,'inactive:r':true}};
  const views=[{user:'a',room:'r',recent:true},{user:'a',room:'r',recent:true},{user:'b',room:'elsewhere',recent:true},{user:'b',room:'r',recent:false},{user:'inactive',room:'r',recent:true}];
  assert.deepEqual(presenceRows('a','r',views,identity),['a']);
  assert.match(migration,/select distinct v\.user_id, true/);
  assert.match(migration,/last_active_at > statement_timestamp\(\) - interval '45 seconds'/);
  assert.doesNotMatch(migration,/general_online|delivered_at|delivery_status/i);
});

test('receipts include only distinct reads for caller-owned, nondeleted outgoing messages in this room',()=>{
  const identity={active:{sender:true,reader:true,other:true},canRead:{'sender:r':true,'reader:r':true,'other:r':true}};
  const messages=[{id:1,room:'r',sender:'sender',deleted:false},{id:2,room:'r',sender:'reader',deleted:false},{id:3,room:'elsewhere',sender:'sender',deleted:false},{id:4,room:'r',sender:'sender',deleted:true}];
  const reads=[{id:1,user:'reader'},{id:1,user:'reader'},{id:2,user:'sender'},{id:3,user:'other'},{id:4,user:'reader'}];
  assert.deepEqual(receiptRows('sender','r',[1,2,3,4],messages,reads,identity),['1:reader']);
  assert.match(migration,/select distinct r\.message_id, r\.user_id/);
  assert.match(migration,/m\.sender_id = caller/);
  assert.match(migration,/m\.deleted_at is null/);
  assert.match(migration,/m\.conversation_id = room/);
});

test('unrelated message IDs, incoming messages, and deleted messages disclose no receipt',()=>{
  const identity={active:{s:true,r:true},canRead:{'s:room':true,'r:room':true}};
  const messages=[{id:7,room:'room',sender:'r',deleted:false},{id:8,room:'room',sender:'s',deleted:true},{id:9,room:'other',sender:'s',deleted:false}];
  const reads=[{id:7,user:'r'},{id:8,user:'r'},{id:9,user:'r'}];
  assert.deepEqual(receiptRows('s','room',[7,8,9,999],messages,reads,identity),[]);
});

test('oversized receipt requests are rejected before lookup',()=>{
  const identity={active:{s:true},canRead:{'s:r':true}};
  assert.throws(()=>receiptRows('s','r',Array.from({length:201},(_,i)=>i),[],[],identity),/unavailable/);
  assert.match(migration,/cardinality\(message_ids\) > 200/);
});

test('PUBLIC, anon, authenticated, service_role revoked before authenticated-only grants',()=>{
  const revokeStart=migration.indexOf('revoke all privileges on function public.connect_conversation_presence');
  const grantStart=migration.indexOf('grant execute on function public.connect_conversation_presence');
  assert.ok(revokeStart>=0&&grantStart>revokeStart);
  assert.match(migration,/from public, anon, authenticated, service_role/);
  assert.match(migration,/to authenticated;/);
  assert.doesNotMatch(migration,/to (public|anon|service_role)\s*;/i);
});

test('read-only preflight checks columns, helpers, target absence, and backing RLS',()=>{
  for(const col of ['last_active_at','conversation_id','user_id','message_id','sender_id','deleted_at'])assert.ok(preflight.includes(`'${col}'`));
  assert.match(preflight,/connect_user_can_read\(uuid,uuid\)/);
  assert.match(preflight,/target function absent/);
  assert.match(preflight,/relrowsecurity/);
  assert.match(preflight,/connect_message_reads/);
});

test('verification checks definer/search_path/grants and direct table access controls',()=>{
  assert.match(verification,/prosecdef/);
  assert.match(verification,/search_path=""/);
  for(const role of ['authenticated','anon','service_role','PUBLIC'])assert.ok(verification.includes(role));
  assert.match(verification,/Presence table RLS enabled/);
  assert.match(verification,/No direct client access to presence table/);
  assert.match(verification,/Receipt table RLS enabled/);
  assert.match(verification,/Authorized own-user receipt policy preserved/);
});

test('read-only checks preserve trusted receipt table grants and audit every applicable policy',()=>{
  for(const privilege of ['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']){
    assert.ok(preflight.includes(`has_table_privilege('service_role',c.oid,'${privilege}')`));
    assert.ok(verification.includes(`has_table_privilege('service_role', 'public.connect_message_reads', '${privilege}')`));
  }
  assert.match(preflight,/cmd in \('SELECT','ALL'\)/);
  assert.match(verification,/cmd in \('SELECT','ALL'\)/);
  assert.match(preflight,/roles && array\['authenticated','public'\]::name\[\]/);
  assert.match(verification,/roles && array\['authenticated','public'\]::name\[\]/);
  assert.match(verification,/No anonymous-applicable receipt SELECT or ALL policy/);
  assert.doesNotMatch(migration,/revoke all on public\.connect_message_reads/i);
  assert.doesNotMatch(migration,/drop policy.*connect_message_reads/i);
});
