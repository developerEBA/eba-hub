begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
do $$ begin
 if to_regclass('public.connect_message_receipts') is not null
 or to_regprocedure('eba_private.connect_user_can_read(uuid,uuid)') is null
 or to_regprocedure('eba_private.notify_connect_message()') is null
 or not (select relrowsecurity from pg_class where oid='public.connect_messages'::regclass)
 then raise exception 'Connect receipt prerequisites changed'; end if;
end $$;

-- One immutable audience row per recipient at send time. Historical messages
-- deliberately have no snapshot; legacy presence-inferred reads are not promoted.
create table public.connect_message_receipts (
 message_id bigint not null references public.connect_messages(id) on delete cascade,
 conversation_id uuid not null references public.connect_conversations(id) on delete cascade,
 sender_id uuid not null references auth.users(id) on delete cascade,
 recipient_id uuid not null, -- keep the original audience denominator after account deletion
 delivered_at timestamptz,
 read_at timestamptz,
 listened_at timestamptz,
 primary key(message_id,recipient_id),
 check(sender_id<>recipient_id),
 check(read_at is null or (delivered_at is not null and read_at>=delivered_at)),
 check(listened_at is null or (read_at is not null and listened_at>=read_at))
);
create index connect_receipts_conversation_idx on public.connect_message_receipts(conversation_id,message_id);
create index connect_receipts_sender_idx on public.connect_message_receipts(sender_id,conversation_id,message_id);
create index connect_receipts_recipient_idx on public.connect_message_receipts(recipient_id,message_id);
alter table public.connect_message_receipts enable row level security;
revoke all on public.connect_message_receipts from public,anon,authenticated,service_role;
grant select on public.connect_message_receipts to authenticated;
-- Realtime uses the same SELECT policy: sender's own messages or recipient's
-- own receipts; no other group's activity, plus current active membership.
create policy "Read own sent or received message receipts" on public.connect_message_receipts for select to authenticated
using ((sender_id=(select auth.uid()) or recipient_id=(select auth.uid()))
 and (select eba_private.hub_is_active()) and eba_private.connect_can_read(conversation_id)
 and eba_private.connect_is_active(recipient_id) and eba_private.connect_user_can_read(recipient_id,conversation_id)
 and exists(select 1 from public.connect_messages m where m.id=connect_message_receipts.message_id and m.deleted_at is null));

-- Existing notify trigger is kept; remove presence-based inferred reads.
-- New incoming notification stays eligible until the client really reads.
create or replace function eba_private.notify_connect_message()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.connect_message_receipts(message_id,conversation_id,sender_id,recipient_id)
 select new.id,new.conversation_id,new.sender_id,p.user_id
 from public.connect_profiles p
 where p.user_id<>new.sender_id and eba_private.connect_is_active(p.user_id)
   and eba_private.connect_user_can_read(p.user_id,new.conversation_id)
 on conflict(message_id,recipient_id) do nothing;
 insert into public.hub_notifications(recipient_id,message_id,conversation_id)
 select r.recipient_id,new.id,new.conversation_id from public.connect_message_receipts r
 where r.message_id=new.id on conflict(recipient_id,message_id) do nothing;
 return new;
end $$;

-- Only the signed-in, still-active recipient can record actual client
-- acknowledgements. No caller-supplied user, room, date, or sender.
create function eba_private.connect_ack_message_receipts(p_kind text,p_message_ids bigint[])
returns integer language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); changed integer;
begin
 if actor is null or not coalesce(eba_private.connect_is_active(actor),false) then raise insufficient_privilege using message='Active account required'; end if;
 if p_kind is null or p_kind not in('delivered','read','listened') or p_message_ids is null or cardinality(p_message_ids)>200
   or exists(select 1 from unnest(p_message_ids) x where x is null or x<1)
 then raise invalid_parameter_value using message='Invalid receipt acknowledgment'; end if;
 update public.connect_message_receipts r set
   delivered_at=coalesce(r.delivered_at,statement_timestamp()),
   read_at=case when p_kind in('read','listened') then coalesce(r.read_at,statement_timestamp()) else r.read_at end,
   listened_at=case when p_kind='listened' then coalesce(r.listened_at,statement_timestamp()) else r.listened_at end
 from public.connect_messages m
 where r.message_id=m.id and r.recipient_id=actor and r.message_id=any(p_message_ids)
   and m.deleted_at is null and m.sender_id<>actor
   and eba_private.connect_user_can_read(actor,m.conversation_id)
   and (p_kind<>'listened' or m.kind='voice')
   and ((p_kind='delivered' and r.delivered_at is null) or (p_kind='read' and r.read_at is null) or (p_kind='listened' and r.listened_at is null));
 get diagnostics changed=row_count;
 if p_kind in('read','listened') then
   -- Keep old unread counts and notification dispatch consistent with true reads
   -- without creating a historical delivery or audience snapshot.
   insert into public.connect_message_reads(user_id,message_id)
   select actor,m.id from public.connect_messages m where m.id=any(p_message_ids) and m.sender_id<>actor
     and m.deleted_at is null and eba_private.connect_user_can_read(actor,m.conversation_id)
     and (p_kind<>'listened' or m.kind='voice') on conflict do nothing;
   update public.hub_notifications n set read_at=statement_timestamp()
   where n.recipient_id=actor and n.read_at is null and n.message_id in (
    select m.id from public.connect_messages m where m.id=any(p_message_ids) and m.sender_id<>actor and m.deleted_at is null
      and eba_private.connect_user_can_read(actor,m.conversation_id) and (p_kind<>'listened' or m.kind='voice'));
 end if;
 return changed;
end $$;
revoke all on function eba_private.connect_ack_message_receipts(text,bigint[]) from public,anon,authenticated,service_role;
grant execute on function eba_private.connect_ack_message_receipts(text,bigint[]) to authenticated;
create function public.connect_ack_message_receipts(p_kind text,p_message_ids bigint[])
returns integer language sql security invoker set search_path='' as $$select eba_private.connect_ack_message_receipts(p_kind,p_message_ids);$$;
revoke all on function public.connect_ack_message_receipts(text,bigint[]) from public,anon,authenticated,service_role;
grant execute on function public.connect_ack_message_receipts(text,bigint[]) to authenticated;

-- Only the outgoing sender may inspect group receipt details. Keep the
-- original audience denominator, but mask former/ineligible member identity
-- and activity. This prevents membership changes overstating "read by all".
create function eba_private.connect_outgoing_receipts(p_room uuid,p_message_ids bigint[])
returns table(message_id bigint,recipient_id uuid,recipient_name text,delivered_at timestamptz,read_at timestamptz,listened_at timestamptz,available boolean)
language sql stable security definer set search_path='' as $$
 select r.message_id,case when a.ok then r.recipient_id end,
 case when a.ok then p.display_name end,
 case when a.ok then r.delivered_at end,case when a.ok then r.read_at end,case when a.ok then r.listened_at end,a.ok
 from public.connect_message_receipts r
 join public.connect_messages m on m.id=r.message_id
 left join public.connect_profiles p on p.user_id=r.recipient_id
 cross join lateral(select coalesce(eba_private.connect_is_active(r.recipient_id) and eba_private.connect_user_can_read(r.recipient_id,r.conversation_id),false) ok) a
 where auth.uid() is not null and eba_private.connect_is_active(auth.uid()) and eba_private.connect_can_read(p_room)
  and cardinality(p_message_ids)<=200 and r.conversation_id=p_room and r.message_id=any(p_message_ids)
  and m.sender_id=auth.uid() and m.deleted_at is null
 order by r.message_id,r.recipient_id;
$$;
revoke all on function eba_private.connect_outgoing_receipts(uuid,bigint[]) from public,anon,authenticated,service_role;
grant execute on function eba_private.connect_outgoing_receipts(uuid,bigint[]) to authenticated;
create function public.connect_outgoing_receipts(p_room uuid,p_message_ids bigint[])
returns table(message_id bigint,recipient_id uuid,recipient_name text,delivered_at timestamptz,read_at timestamptz,listened_at timestamptz,available boolean)
language sql stable security invoker set search_path='' as $$select * from eba_private.connect_outgoing_receipts(p_room,p_message_ids);$$;
revoke all on function public.connect_outgoing_receipts(uuid,bigint[]) from public,anon,authenticated,service_role;
grant execute on function public.connect_outgoing_receipts(uuid,bigint[]) to authenticated;
-- Realtime carries row-change invalidations; authorized projection still
-- supplies only permitted sender receipt details.
-- Legacy chat-level "mark read" is retained for messages sent before the
-- snapshot rollout; new messages require an actual per-message read acknowledgment.
create or replace function eba_private.connect_read_chat(room uuid,through_id bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not eba_private.connect_is_active(auth.uid()) or not eba_private.connect_can_read(room) then raise insufficient_privilege using message='Conversation unavailable'; end if;
 insert into public.connect_message_reads(user_id,message_id)
 select auth.uid(),m.id from public.connect_messages m
 where m.conversation_id=room and m.id<=through_id and m.sender_id<>auth.uid()
 and (not exists(select 1 from public.connect_message_receipts r where r.message_id=m.id)
   or exists(select 1 from public.connect_message_receipts r where r.message_id=m.id and r.recipient_id=auth.uid() and r.read_at is not null))
 on conflict do nothing;
 update public.hub_notifications n set read_at=statement_timestamp()
 where n.recipient_id=auth.uid() and n.conversation_id=room and n.message_id<=through_id and n.read_at is null
 and exists(select 1 from public.connect_message_reads r where r.message_id=n.message_id and r.user_id=auth.uid());
end $$;
-- Legacy public projection now exposes only actually acknowledged reads;
-- old presence-derived rows are not presented as proof of reading.
create or replace function public.connect_outgoing_read_receipts(room uuid,message_ids bigint[])
returns table(message_id bigint,reader_id uuid) language sql stable security definer set search_path='' as $$
 select r.message_id,r.recipient_id from eba_private.connect_outgoing_receipts(room,message_ids) r where r.available and r.read_at is not null;
$$;
alter publication supabase_realtime add table public.connect_message_receipts;
notify pgrst, 'reload schema';
commit;
