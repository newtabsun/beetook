-- 055 · Live reliability + Creator Rewards.
-- 1) live_rooms.host_seen_at: host heartbeat, so a dead / killed host app drops out of the live list within a minute.
-- 2) live activity chat: a 'join' event kind (visible to everyone in the room).
-- 3) Creator Rewards: eligible creators (10k followers, 100k views, partner L2) can switch it ON; every 100 likes
--    received while ON (per video) pay 30 coins into their Earnings balance.
BEGIN;

-- ---------- 1 · live host heartbeat ----------
ALTER TABLE app_9e1318caf6_live_rooms ADD COLUMN IF NOT EXISTS host_seen_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS live_rooms_host_seen_idx ON app_9e1318caf6_live_rooms(is_live, host_seen_at DESC);

-- ---------- 2 · live events: 'join' kind ----------
ALTER TABLE app_9e1318caf6_live_events DROP CONSTRAINT IF EXISTS app_9e1318caf6_live_events_kind_check;
ALTER TABLE app_9e1318caf6_live_events ADD CONSTRAINT app_9e1318caf6_live_events_kind_check
  CHECK (kind IN ('sticker','gift','comment','like','request','decline','kick','invite','share','join'));
DROP POLICY IF EXISTS le_ins ON app_9e1318caf6_live_events;
CREATE POLICY le_ins ON app_9e1318caf6_live_events FOR INSERT TO public WITH CHECK (
  auth.uid() = user_id AND (
    kind IN ('sticker','comment','like','request','share','join') OR
    (kind IN ('decline','kick','invite') AND EXISTS (
      SELECT 1 FROM app_9e1318caf6_live_rooms r WHERE r.id = app_9e1318caf6_live_events.room_id AND r.host_id = auth.uid()))
  )
);

-- ---------- 3 · Creator Rewards ----------
CREATE TABLE IF NOT EXISTS app_9e1318caf6_creator_rewards (
  user_id uuid PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  enabled_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS app_9e1318caf6_creator_reward_likes (
  id bigserial PRIMARY KEY,
  owner_id uuid NOT NULL,
  post_id uuid NOT NULL,
  liker_id uuid NOT NULL,
  consumed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS creator_reward_likes_pending_idx
  ON app_9e1318caf6_creator_reward_likes(owner_id, post_id) WHERE NOT consumed;
CREATE TABLE IF NOT EXISTS app_9e1318caf6_creator_reward_ledger (
  id bigserial PRIMARY KEY,
  owner_id uuid NOT NULL,
  post_id uuid NOT NULL,
  likes integer NOT NULL,
  coins bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS creator_reward_ledger_owner_idx ON app_9e1318caf6_creator_reward_ledger(owner_id, created_at DESC);

ALTER TABLE app_9e1318caf6_creator_rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_9e1318caf6_creator_reward_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_9e1318caf6_creator_reward_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_9e1318caf6_creator_rewards, app_9e1318caf6_creator_reward_likes, app_9e1318caf6_creator_reward_ledger FROM anon, authenticated;

CREATE OR REPLACE FUNCTION app_9e1318caf6_creator_eligible(p_user uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE f bigint := 0; v bigint := 0; lv integer := 1;
BEGIN
  SELECT coalesce(followers_count, 0), coalesce(views_count, 0) INTO f, v FROM app_9e1318caf6_profiles WHERE id = p_user;
  SELECT o_level INTO lv FROM app_9e1318caf6_partner_calc(p_user);
  RETURN jsonb_build_object(
    'followers', f, 'views', v, 'partner_level', coalesce(lv, 1),
    'followers_ok', f >= 10000, 'views_ok', v >= 100000, 'partner_ok', coalesce(lv, 1) >= 2,
    'eligible', f >= 10000 AND v >= 100000 AND coalesce(lv, 1) >= 2);
END $$;

CREATE OR REPLACE FUNCTION app_9e1318caf6_creator_rewards_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid(); on_ boolean := false; el jsonb;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  SELECT coalesce((SELECT enabled FROM app_9e1318caf6_creator_rewards WHERE user_id = me), false) INTO on_;
  el := app_9e1318caf6_creator_eligible(me);
  RETURN el || jsonb_build_object('enabled', on_);
END $$;

CREATE OR REPLACE FUNCTION app_9e1318caf6_creator_rewards_set(p_on boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid(); el jsonb;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  el := app_9e1318caf6_creator_eligible(me);
  IF p_on AND NOT (el->>'eligible')::boolean THEN RAISE EXCEPTION 'You are not eligible for Creator Rewards yet'; END IF;
  INSERT INTO app_9e1318caf6_creator_rewards(user_id, enabled, enabled_at, updated_at)
    VALUES (me, coalesce(p_on, false), CASE WHEN p_on THEN now() END, now())
    ON CONFLICT (user_id) DO UPDATE SET enabled = coalesce(p_on, false),
      enabled_at = CASE WHEN p_on THEN coalesce(app_9e1318caf6_creator_rewards.enabled_at, now()) END,
      updated_at = now();
  RETURN el || jsonb_build_object('enabled', coalesce(p_on, false));
END $$;

CREATE OR REPLACE FUNCTION app_9e1318caf6_creator_rewards_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid(); el jsonb; on_ boolean := false;
  day_start timestamptz; week_start timestamptz; month_start timestamptz; tz text := 'Africa/Addis_Ababa';
  t bigint; w bigint; mo bigint; tot bigint; pending bigint; recent jsonb;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  SELECT coalesce((SELECT enabled FROM app_9e1318caf6_creator_rewards WHERE user_id = me), false) INTO on_;
  el := app_9e1318caf6_creator_eligible(me);
  day_start := date_trunc('day', now() AT TIME ZONE tz) AT TIME ZONE tz;
  week_start := date_trunc('week', now() AT TIME ZONE tz) AT TIME ZONE tz;
  month_start := date_trunc('month', now() AT TIME ZONE tz) AT TIME ZONE tz;
  SELECT
    coalesce(sum(coins) FILTER (WHERE created_at >= day_start), 0),
    coalesce(sum(coins) FILTER (WHERE created_at >= week_start), 0),
    coalesce(sum(coins) FILTER (WHERE created_at >= month_start), 0),
    coalesce(sum(coins), 0)
    INTO t, w, mo, tot
    FROM app_9e1318caf6_creator_reward_ledger WHERE owner_id = me;
  SELECT count(*) INTO pending FROM app_9e1318caf6_creator_reward_likes WHERE owner_id = me AND NOT consumed;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'post_id', r.post_id, 'likes', r.likes, 'coins', r.coins, 'created_at', r.created_at)
           ORDER BY r.created_at DESC), '[]'::jsonb) INTO recent
    FROM (SELECT * FROM app_9e1318caf6_creator_reward_ledger WHERE owner_id = me ORDER BY created_at DESC LIMIT 20) r;
  RETURN el || jsonb_build_object('enabled', on_, 'pending_likes', pending,
    'income', jsonb_build_object('today', t, 'week', w, 'month', mo, 'total', tot), 'recent', recent);
END $$;

-- One like received while the creator has Creator Rewards ON = one counted like. Every 100 counted likes of a video
-- pay 30 coins into Earnings (videos under 100 likes pay nothing; likes while OFF are never counted).
CREATE OR REPLACE FUNCTION app_9e1318caf6_creator_reward_on_like()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE owner uuid; pending int;
BEGIN
  SELECT user_id INTO owner FROM app_9e1318caf6_posts WHERE id = NEW.post_id;
  IF owner IS NULL OR owner = NEW.user_id THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM app_9e1318caf6_creator_rewards WHERE user_id = owner AND enabled) THEN RETURN NEW; END IF;
  INSERT INTO app_9e1318caf6_creator_reward_likes(owner_id, post_id, liker_id) VALUES (owner, NEW.post_id, NEW.user_id);
  SELECT count(*) INTO pending FROM app_9e1318caf6_creator_reward_likes WHERE owner_id = owner AND post_id = NEW.post_id AND NOT consumed;
  IF pending >= 100 THEN
    UPDATE app_9e1318caf6_creator_reward_likes SET consumed = true WHERE id IN (
      SELECT id FROM app_9e1318caf6_creator_reward_likes
       WHERE owner_id = owner AND post_id = NEW.post_id AND NOT consumed ORDER BY id LIMIT 100);
    INSERT INTO app_9e1318caf6_creator_reward_ledger(owner_id, post_id, likes, coins) VALUES (owner, NEW.post_id, 100, 30);
    PERFORM app_9e1318caf6_credit(owner, 30, 'creator_reward', 'Creator Rewards', '100 likes on your video', 'earnings');
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS zz_creator_reward_like ON app_9e1318caf6_likes;
CREATE TRIGGER zz_creator_reward_like AFTER INSERT ON app_9e1318caf6_likes
  FOR EACH ROW EXECUTE FUNCTION app_9e1318caf6_creator_reward_on_like();

REVOKE ALL ON FUNCTION app_9e1318caf6_creator_eligible(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_9e1318caf6_creator_rewards_status() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_9e1318caf6_creator_rewards_set(boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_9e1318caf6_creator_rewards_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_9e1318caf6_creator_rewards_status() TO authenticated;
GRANT EXECUTE ON FUNCTION app_9e1318caf6_creator_rewards_set(boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION app_9e1318caf6_creator_rewards_overview() TO authenticated;

-- ---------- 4 · stale live cleanup (host app killed / battery dead): drop the live from the list after 75 s ----------
SELECT cron.unschedule('beetook_live_stale') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'beetook_live_stale');
SELECT cron.schedule('beetook_live_stale', '* * * * *', $$
  UPDATE app_9e1318caf6_live_rooms
     SET is_live = false, ended_at = coalesce(ended_at, now())
   WHERE is_live AND host_seen_at < now() - interval '75 seconds'
$$);

-- ---------- 5 · games are free: no coin staking (Play Store policy) ----------
-- p_stake = 0 is now valid (and what the app sends); a positive stake keeps working for old clients.
CREATE OR REPLACE FUNCTION app_9e1318caf6_game_invite(p_game text, p_opponent uuid, p_room text, p_stake bigint, p_duration integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE me uuid := auth.uid(); bal bigint; sid uuid;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  IF p_game NOT IN ('front-war','car-racing','motor-racing','marathon','boxing-match','shootout','number-spin','fast-tap','gift-bomb') THEN RAISE EXCEPTION 'Unknown game'; END IF;
  IF p_opponent IS NULL OR p_opponent = me THEN RAISE EXCEPTION 'Choose another player'; END IF;
  IF coalesce(p_stake, 0) < 0 OR p_stake > 1000000 THEN RAISE EXCEPTION 'Invalid stake'; END IF;
  IF coalesce(p_duration, 0) NOT BETWEEN 60 AND 3600 THEN RAISE EXCEPTION 'Duration must be 1 to 60 minutes'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app_9e1318caf6_live_rooms WHERE id::text = p_room AND host_id = me AND is_live) THEN
    RAISE EXCEPTION 'Only the host of a running live can start a game'; END IF;
  IF NOT app_9e1318caf6_game_is_reachable(p_opponent) THEN RAISE EXCEPTION 'This user is offline right now'; END IF;
  UPDATE app_9e1318caf6_game_sessions SET status = 'expired', updated_at = now() WHERE status = 'pending' AND expires_at < now();
  IF EXISTS (SELECT 1 FROM app_9e1318caf6_game_sessions WHERE status IN ('pending','active')
             AND (host_id IN (me, p_opponent) OR opponent_id IN (me, p_opponent))) THEN
    RAISE EXCEPTION 'You or this player already has a game in progress'; END IF;
  IF p_stake > 0 THEN
    INSERT INTO app_9e1318caf6_wallets(user_id) VALUES (me) ON CONFLICT DO NOTHING;
    SELECT purchased_balance + earnings_balance INTO bal FROM app_9e1318caf6_wallets WHERE user_id = me;
    IF bal < p_stake THEN RAISE EXCEPTION 'insufficient coins'; END IF;
  END IF;
  INSERT INTO app_9e1318caf6_game_sessions(game, host_id, opponent_id, host_room, stake, duration_s)
    VALUES (p_game, me, p_opponent, p_room, coalesce(p_stake, 0), p_duration) RETURNING id INTO sid;
  RETURN sid;
END $function$;
COMMIT;
