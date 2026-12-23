-- 057 · Marketplace becomes listings + chat only; boost, Creator Rewards and account deletion fixes.
-- Safe with app versions that are already installed: their Buy / market-balance buttons simply stop working.
BEGIN;

-- 1) Coins sitting in a market balance go back to the owner's Purchased balance in full (no 5% fee), with a history line.
--    Stops if any order is still open, so nothing held in escrow can be lost.
DO $$
DECLARE r record;
BEGIN
  LOCK TABLE public.app_9e1318caf6_market_orders, public.app_9e1318caf6_market_balances IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM public.app_9e1318caf6_market_orders WHERE status NOT IN ('completed', 'cancelled')) THEN
    RAISE EXCEPTION 'Open marketplace orders exist; settle them first';
  END IF;
  FOR r IN SELECT user_id, balance FROM public.app_9e1318caf6_market_balances WHERE balance > 0 FOR UPDATE LOOP
    INSERT INTO public.app_9e1318caf6_wallets(user_id) VALUES (r.user_id) ON CONFLICT DO NOTHING;
    UPDATE public.app_9e1318caf6_wallets SET purchased_balance = purchased_balance + r.balance, updated_at = now() WHERE user_id = r.user_id;
    INSERT INTO public.app_9e1318caf6_wallet_txns(user_id, kind, category, title, sub, amount, status, purchased_delta, earnings_delta)
      VALUES (r.user_id, 'in', 'market', 'From market balance', 'Market balance closed · returned in full', r.balance, 'completed', r.balance, 0);
    UPDATE public.app_9e1318caf6_market_balances SET balance = 0, updated_at = now() WHERE user_id = r.user_id;
  END LOOP;
END $$;

-- 2) No more in-app buying, escrow or market balance.
REVOKE EXECUTE ON FUNCTION public.app_9e1318caf6_mkt_transfer(text, bigint) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.app_9e1318caf6_mkt_request(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.app_9e1318caf6_mkt_act(uuid, text, text, text) FROM PUBLIC, anon, authenticated;

-- 3) Sellers can mark their own product as sold, or put it back on sale.
CREATE OR REPLACE FUNCTION public.app_9e1318caf6_mkt_set_status(p_item uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('active', 'sold') THEN RAISE EXCEPTION 'Invalid status'; END IF;
  IF p_status = 'active' AND (SELECT count(*) FROM app_9e1318caf6_market_items
       WHERE user_id = auth.uid() AND status = 'active' AND id <> p_item) >= 20 THEN
    RAISE EXCEPTION 'Listing limit reached (20 active products)';
  END IF;
  UPDATE app_9e1318caf6_market_items SET status = p_status WHERE id = p_item AND user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Not your item'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.app_9e1318caf6_mkt_set_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_9e1318caf6_mkt_set_status(uuid, text) TO authenticated;

-- 4) boosted_until is managed by the boost function.
CREATE OR REPLACE FUNCTION public.app_9e1318caf6_lock_boost()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN NEW.boosted_until := NULL; ELSE NEW.boosted_until := OLD.boosted_until; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS posts_lock_boost ON public.app_9e1318caf6_posts;
CREATE TRIGGER posts_lock_boost BEFORE INSERT OR UPDATE ON public.app_9e1318caf6_posts
  FOR EACH ROW EXECUTE FUNCTION public.app_9e1318caf6_lock_boost();

-- 5) Creator Rewards: one like per person and video is counted once, even if it is removed and added again.
DELETE FROM public.app_9e1318caf6_creator_reward_likes a USING public.app_9e1318caf6_creator_reward_likes b
  WHERE a.post_id = b.post_id AND a.liker_id = b.liker_id AND a.id > b.id;
CREATE UNIQUE INDEX IF NOT EXISTS creator_reward_likes_once_idx ON public.app_9e1318caf6_creator_reward_likes(post_id, liker_id);
CREATE OR REPLACE FUNCTION public.app_9e1318caf6_creator_reward_on_like()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE owner uuid; pending int; n int;
BEGIN
  SELECT user_id INTO owner FROM app_9e1318caf6_posts WHERE id = NEW.post_id;
  IF owner IS NULL OR owner = NEW.user_id THEN RETURN NEW; END IF;
  -- The row lock makes simultaneous likes wait, so a reward is never paid twice.
  PERFORM 1 FROM app_9e1318caf6_creator_rewards WHERE user_id = owner AND enabled FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  INSERT INTO app_9e1318caf6_creator_reward_likes(owner_id, post_id, liker_id) VALUES (owner, NEW.post_id, NEW.user_id) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN RETURN NEW; END IF;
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

-- 6) Deleting an account also deletes AI host conversations and other records that are not linked to the login row.
CREATE OR REPLACE FUNCTION public.app_9e1318caf6_delete_account()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'auth' AS $$
DECLARE me uuid := auth.uid();
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  DELETE FROM app_9e1318caf6_ai_host_messages WHERE user_key = 'u:' || me::text;
  DELETE FROM app_9e1318caf6_ai_host_usage WHERE user_key = 'u:' || me::text;
  DELETE FROM app_9e1318caf6_creator_reward_likes WHERE owner_id = me;
  DELETE FROM app_9e1318caf6_creator_rewards WHERE user_id = me;
  DELETE FROM app_9e1318caf6_view_events WHERE user_id = me;
  DELETE FROM app_9e1318caf6_group_reads WHERE user_id = me;
  DELETE FROM app_9e1318caf6_notice_seen WHERE user_id = me;
  DELETE FROM app_9e1318caf6_posts WHERE user_id = me;
  DELETE FROM app_9e1318caf6_profiles WHERE id = me;
  DELETE FROM app_9e1318caf6_wallets WHERE user_id = me;
  DELETE FROM auth.users WHERE id = me;
END $$;

COMMIT;
NOTIFY pgrst, 'reload schema';
