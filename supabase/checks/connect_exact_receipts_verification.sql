begin read only;
select
 (select relrowsecurity from pg_class where oid='public.connect_message_receipts'::regclass) as receipt_rls,
 has_table_privilege('authenticated','public.connect_message_receipts','SELECT') as authenticated_receipt_read,
 not has_table_privilege('authenticated','public.connect_message_receipts','INSERT') and
 not has_table_privilege('authenticated','public.connect_message_receipts','UPDATE') and
 not has_table_privilege('authenticated','public.connect_message_receipts','DELETE') as no_client_receipt_write,
 not has_table_privilege('anon','public.connect_message_receipts','SELECT') as anon_no_read,
 has_function_privilege('authenticated','public.connect_ack_message_receipts(text,bigint[])','EXECUTE') as ack_available,
 not has_function_privilege('anon','public.connect_ack_message_receipts(text,bigint[])','EXECUTE') as anon_no_ack,
 has_function_privilege('authenticated','public.connect_outgoing_receipts(uuid,bigint[])','EXECUTE') as outgoing_available,
 not has_function_privilege('anon','public.connect_outgoing_receipts(uuid,bigint[])','EXECUTE') as anon_no_outgoing,
 exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='connect_message_receipts') as realtime_enabled,
 not exists(select 1 from public.connect_message_receipts where sender_id=recipient_id or (read_at is not null and delivered_at is null) or (listened_at is not null and read_at is null)) as receipt_invariants;
rollback;
