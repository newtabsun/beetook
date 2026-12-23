-- 059 · A video blocked by the content check pauses the uploader's posting for 24 hours.
-- Uses the existing access_blocks table, so admins see it under blocks and can lift it early.
BEGIN;

-- Only the server (ai-host) can give a strike. Returns when posting opens again; null for admins.
CREATE OR REPLACE FUNCTION public.app_9e1318caf6_content_strike(p_user uuid)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE until_at timestamptz := now() + interval '24 hours';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app_9e1318caf6_profiles WHERE id = p_user) THEN RETURN NULL; END IF;
  IF coalesce((SELECT is_admin FROM app_9e1318caf6_profiles WHERE id = p_user), false) THEN RETURN NULL; END IF;
  -- A longer or permanent admin block stays as it is.
  IF EXISTS (SELECT 1 FROM app_9e1318caf6_access_blocks WHERE kind = 'post' AND user_id = p_user AND NOT lifted
             AND (expires_at IS NULL OR expires_at > until_at)) THEN
    RETURN (SELECT CASE WHEN bool_or(expires_at IS NULL) THEN NULL ELSE max(expires_at) END FROM app_9e1318caf6_access_blocks
             WHERE kind = 'post' AND user_id = p_user AND NOT lifted AND (expires_at IS NULL OR expires_at > now()));
  END IF;
  UPDATE app_9e1318caf6_access_blocks SET lifted = true WHERE kind = 'post' AND user_id = p_user AND NOT lifted;
  INSERT INTO app_9e1318caf6_access_blocks(kind, user_id, reason, expires_at)
    VALUES ('post', p_user, 'Prohibited sexual content (24 hours)', until_at);
  RETURN until_at;
END $$;
REVOKE ALL ON FUNCTION public.app_9e1318caf6_content_strike(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_9e1318caf6_content_strike(uuid) TO service_role;

-- The app asks this before an upload starts. Null = posting is open.
CREATE OR REPLACE FUNCTION public.app_9e1318caf6_my_post_block()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object('reason', coalesce(b.reason, ''), 'until', b.expires_at)
    FROM app_9e1318caf6_access_blocks b
   WHERE b.kind = 'post' AND NOT b.lifted AND (b.expires_at IS NULL OR b.expires_at > now())
     AND (b.user_id IS NULL OR b.user_id = auth.uid())
     AND NOT coalesce((SELECT is_admin FROM app_9e1318caf6_profiles WHERE id = auth.uid()), false)
   ORDER BY b.expires_at DESC NULLS FIRST LIMIT 1 $$;
REVOKE ALL ON FUNCTION public.app_9e1318caf6_my_post_block() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_9e1318caf6_my_post_block() TO authenticated;

-- Blocked people may still save drafts, but cannot publish them. Posts that were already scheduled are not affected.
CREATE OR REPLACE FUNCTION public.app_9e1318caf6_chk_post()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.status = 'draft' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM 'draft' THEN RETURN NEW; END IF;
  IF app_9e1318caf6_blocked('post', NEW.user_id) IS NOT NULL THEN
    RAISE EXCEPTION 'POST_BLOCKED: %', app_9e1318caf6_blocked('post', NEW.user_id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS chk_post_block ON public.app_9e1318caf6_posts;
CREATE TRIGGER chk_post_block BEFORE INSERT OR UPDATE OF status ON public.app_9e1318caf6_posts
  FOR EACH ROW EXECUTE FUNCTION public.app_9e1318caf6_chk_post();

COMMIT;
NOTIFY pgrst, 'reload schema';
