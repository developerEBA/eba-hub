begin;

-- This migration adds two read-only, authorized projections over existing
-- Connect presence and receipt rows. It does not add delivery receipts or
-- general-online state.
do $$
begin
  if to_regclass('public.connect_active_views') is null
    or to_regclass('public.connect_message_reads') is null
    or to_regclass('public.connect_messages') is null
    or to_regclass('public.connect_conversations') is null
    or to_regclass('public.staff_memberships') is null
    or to_regprocedure('eba_private.connect_can_read(uuid)') is null
    or to_regprocedure('eba_private.connect_is_active(uuid)') is null
    or to_regprocedure('eba_private.connect_user_can_read(uuid,uuid)') is null then
    raise exception 'Connect presence/receipt prerequisites missing; run the read-only preflight';
  end if;

  if to_regprocedure('public.connect_conversation_presence(uuid)') is not null
    or to_regprocedure('public.connect_outgoing_read_receipts(uuid,bigint[])') is not null then
    raise exception 'Connect presence/receipt RPC signature already exists; inspect it and do not replace it';
  end if;
end
$$;

-- This reports only recently active-in-this-conversation state. It does not
-- infer or report general online status from the activity table.
create function public.connect_conversation_presence(room uuid)
returns table(user_id uuid, active_in_conversation boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null or room is null
    or eba_private.connect_is_active(caller) is not true
    or eba_private.connect_can_read(room) is not true then
    raise insufficient_privilege using message='Conversation unavailable';
  end if;

  return query
    select distinct v.user_id, true
    from public.connect_active_views as v
    where v.conversation_id = room
      and v.last_active_at > statement_timestamp() - interval '45 seconds'
      and eba_private.connect_is_active(v.user_id) is true
      and eba_private.connect_user_can_read(v.user_id, room) is true;
end
$$;

create function public.connect_outgoing_read_receipts(room uuid, message_ids bigint[])
returns table(message_id bigint, reader_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null or room is null or message_ids is null
    or cardinality(message_ids) > 200
    or eba_private.connect_is_active(caller) is not true
    or eba_private.connect_can_read(room) is not true then
    raise insufficient_privilege using message='Conversation unavailable';
  end if;

  return query
    select distinct r.message_id, r.user_id
    from public.connect_message_reads as r
    join public.connect_messages as m on m.id = r.message_id
    where m.conversation_id = room
      and m.sender_id = caller
      and m.deleted_at is null
      and m.id = any(message_ids)
      and r.user_id <> caller
      and eba_private.connect_is_active(r.user_id) is true
      and eba_private.connect_user_can_read(r.user_id, room) is true;
end
$$;

-- Functions are not callable by PUBLIC, anonymous users, or service_role.
-- Authenticated callers reach only the guarded projections above.
revoke all privileges on function public.connect_conversation_presence(uuid)
  from public, anon, authenticated, service_role;
revoke all privileges on function public.connect_outgoing_read_receipts(uuid,bigint[])
  from public, anon, authenticated, service_role;
grant execute on function public.connect_conversation_presence(uuid) to authenticated;
grant execute on function public.connect_outgoing_read_receipts(uuid,bigint[]) to authenticated;

commit;
