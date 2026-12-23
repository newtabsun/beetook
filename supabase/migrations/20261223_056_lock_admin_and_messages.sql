-- 056 · Security: close self-promotion to admin and two smaller write gaps.
-- 1) profiles: signed-in users had UPDATE/INSERT on EVERY column, including is_admin. Only safe columns remain.
--    (The app saves profiles through app_9e1318caf6_update_profile / set_username, which are unaffected.)
-- 2) messages: the recipient could rewrite the text of a received message. Only "read" stays editable.
-- 3) comments: an old policy let people comment on posts whose comments are turned off.
BEGIN;

REVOKE INSERT, UPDATE ON public.app_9e1318caf6_profiles FROM anon, authenticated;
GRANT INSERT (id, display_name, bio, avatar_url, links) ON public.app_9e1318caf6_profiles TO authenticated;
GRANT UPDATE (id, display_name, bio, avatar_url, links) ON public.app_9e1318caf6_profiles TO authenticated;

REVOKE UPDATE ON public.app_9e1318caf6_messages FROM anon, authenticated;
GRANT UPDATE (read) ON public.app_9e1318caf6_messages TO authenticated;

DROP POLICY IF EXISTS p_com_ins ON public.app_9e1318caf6_comments;

COMMIT;
NOTIFY pgrst, 'reload schema';
