-- Creator Rewards: views earn too, next to likes, both only while the program is ON.
-- The rates are not published: they are one row in creator_reward_rates, set in the database and never written in this repository.
-- Rewards are added once a day in one sum, so a single payment does not give the rates away.
CREATE TABLE IF NOT EXISTS public.app_9e1318caf6_creator_reward_rates (
  one boolean PRIMARY KEY DEFAULT true CHECK (one),
  like_step integer NOT NULL CHECK (like_step > 0), like_coins integer NOT NULL CHECK (like_coins >= 0),
  view_step integer NOT NULL CHECK (view_step > 0), view_coins integer NOT NULL CHECK (view_coins >= 0)
);
ALTER TABLE public.app_9e1318caf6_creator_reward_rates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_9e1318caf6_creator_reward_rates FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS public.app_9e1318caf6_creator_reward_views (
  owner_id uuid NOT NULL,
  post_id uuid NOT NULL,
  pending integer NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_id, post_id)
);
ALTER TABLE public.app_9e1318caf6_creator_reward_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_9e1318caf6_creator_reward_views FROM anon, authenticated;
ALTER TABLE public.app_9e1318caf6_creator_reward_ledger ADD COLUMN IF NOT EXISTS views integer NOT NULL DEFAULT 0;

-- Likes: only remembered here (once per person and video), paid by the daily sum.
CREATE OR REPLACE FUNCTION public.app_9e1318caf6_creator_reward_on_like()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE owner uuid;
BEGIN
  SELECT p.user_id INTO owner FROM app_9e1318caf6_posts p JOIN app_9e1318caf6_creator_rewards c ON c.user_id = p.user_id AND c.enabled WHERE p.id = NEW.post_id;
  IF owner IS NULL OR owner = NEW.user_id THEN RETURN NEW; END IF;
  INSERT INTO app_9e1318caf6_creator_reward_likes(owner_id, post_id, liker_id) VALUES (owner, NEW.post_id, NEW.user_id) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;

-- Views: post_views has one row per person and video, so every person counts once.
CREATE OR REPLACE FUNCTION public.app_9e1318caf6_creator_reward_on_view()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE owner uuid;
BEGIN
  SELECT p.user_id INTO owner FROM app_9e1318caf6_posts p JOIN app_9e1318caf6_creator_rewards c ON c.user_id = p.user_id AND c.enabled WHERE p.id = NEW.post_id;
  IF owner IS NULL OR owner = NEW.user_id THEN RETURN NEW; END IF;
  INSERT INTO app_9e1318caf6_creator_reward_views(owner_id, post_id, pending) VALUES (owner, NEW.post_id, 1)
    ON CONFLICT (owner_id, post_id) DO UPDATE SET pending = app_9e1318caf6_creator_reward_views.pending + 1;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.app_9e1318caf6_creator_reward_on_view() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_creator_reward_view ON public.app_9e1318caf6_post_views;
CREATE TRIGGER zz_creator_reward_view AFTER INSERT ON public.app_9e1318caf6_post_views FOR EACH ROW EXECUTE FUNCTION public.app_9e1318caf6_creator_reward_on_view();

-- Once a day: only whole steps per video are paid, the rest stays for the next days.
CREATE OR REPLACE FUNCTION public.app_9e1318caf6_creator_rewards_settle()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q app_9e1318caf6_creator_reward_rates; o uuid; r record; sum_ bigint; paid int := 0;
BEGIN
  SELECT * INTO q FROM app_9e1318caf6_creator_reward_rates;
  IF NOT FOUND THEN RETURN 0; END IF; -- nothing is lost: likes and views wait for the next run
  FOR o IN SELECT user_id FROM app_9e1318caf6_creator_rewards ORDER BY user_id LOOP
    PERFORM 1 FROM app_9e1318caf6_creator_rewards WHERE user_id = o FOR UPDATE; -- two runs at once never pay twice
    sum_ := 0;
    FOR r IN SELECT post_id, count(*)::int / q.like_step AS k FROM app_9e1318caf6_creator_reward_likes
              WHERE owner_id = o AND NOT consumed GROUP BY post_id HAVING count(*) >= q.like_step LOOP
      UPDATE app_9e1318caf6_creator_reward_likes SET consumed = true WHERE id IN (
        SELECT id FROM app_9e1318caf6_creator_reward_likes WHERE owner_id = o AND post_id = r.post_id AND NOT consumed ORDER BY id LIMIT r.k * q.like_step);
      INSERT INTO app_9e1318caf6_creator_reward_ledger(owner_id, post_id, likes, views, coins) VALUES (o, r.post_id, r.k * q.like_step, 0, r.k * q.like_coins);
      sum_ := sum_ + r.k * q.like_coins;
    END LOOP;
    FOR r IN SELECT post_id, pending / q.view_step AS k FROM app_9e1318caf6_creator_reward_views WHERE owner_id = o AND pending >= q.view_step FOR UPDATE LOOP
      UPDATE app_9e1318caf6_creator_reward_views SET pending = pending - r.k * q.view_step WHERE owner_id = o AND post_id = r.post_id;
      INSERT INTO app_9e1318caf6_creator_reward_ledger(owner_id, post_id, likes, views, coins) VALUES (o, r.post_id, 0, r.k * q.view_step, r.k * q.view_coins);
      sum_ := sum_ + r.k * q.view_coins;
    END LOOP;
    IF sum_ > 0 THEN
      PERFORM app_9e1318caf6_credit(o, sum_, 'creator_reward', 'Creator Rewards', 'Daily reward', 'earnings'); paid := paid + 1;
    END IF;
  END LOOP;
  RETURN paid;
END $$;
REVOKE EXECUTE ON FUNCTION public.app_9e1318caf6_creator_rewards_settle() FROM PUBLIC, anon, authenticated;

-- The page gets the income only, no counts that would show the rates (the two old fields stay for older versions of the app).
CREATE OR REPLACE FUNCTION public.app_9e1318caf6_creator_rewards_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid(); tz text := 'Africa/Addis_Ababa'; t bigint; w bigint; mo bigint; tot bigint; on_ boolean;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  SELECT coalesce((SELECT enabled FROM app_9e1318caf6_creator_rewards WHERE user_id = me), false) INTO on_;
  SELECT coalesce(sum(coins) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE tz) AT TIME ZONE tz), 0),
         coalesce(sum(coins) FILTER (WHERE created_at >= date_trunc('week', now() AT TIME ZONE tz) AT TIME ZONE tz), 0),
         coalesce(sum(coins) FILTER (WHERE created_at >= date_trunc('month', now() AT TIME ZONE tz) AT TIME ZONE tz), 0),
         coalesce(sum(coins), 0)
    INTO t, w, mo, tot FROM app_9e1318caf6_creator_reward_ledger WHERE owner_id = me;
  RETURN app_9e1318caf6_creator_eligible(me) || jsonb_build_object('enabled', on_, 'pending_likes', 0, 'recent', '[]'::jsonb,
    'income', jsonb_build_object('today', t, 'week', w, 'month', mo, 'total', tot));
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('beetook_creator_rewards', '10 21 * * *', 'select public.app_9e1318caf6_creator_rewards_settle()'); -- 00:10 in Addis Ababa
  END IF;
END $$;
