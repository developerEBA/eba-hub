-- EBA Hub: prevent cross-member reads of staged/unlinked voice notes.
-- No object, bucket, message, role, or grant is modified.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $guard$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'storage' AND c.relname = 'objects'
      AND p.polname = 'Authorized members read linked voice files or own staged files'
      AND p.polcmd = 'r' AND p.polpermissive
      AND p.polroles = ARRAY[(SELECT oid FROM pg_roles WHERE rolname = 'authenticated')]
      AND p.polwithcheck IS NULL
      AND md5(pg_get_expr(p.polqual,p.polrelid)) = 'd770080d721bd26374ee379366a17ecb'
  ) THEN
    RAISE EXCEPTION 'Expected Connect voice SELECT policy has changed; re-review before applying.';
  END IF;
END
$guard$;

ALTER POLICY "Authorized members read linked voice files or own staged files"
ON storage.objects
USING (
  bucket_id = 'connect-voice'
  AND EXISTS (
    SELECT 1 FROM public.connect_conversations c
    WHERE c.id::text = split_part(storage.objects.name, '/', 1)
      AND eba_private.connect_can_read(c.id)
      AND (
        split_part(storage.objects.name, '/', 2) = (SELECT auth.uid())::text
        OR EXISTS (
          SELECT 1 FROM public.connect_messages m
          WHERE m.audio_path = storage.objects.name
            AND m.conversation_id = c.id
            AND eba_private.connect_can_read(c.id)
        )
      )
  )
);
COMMIT;
