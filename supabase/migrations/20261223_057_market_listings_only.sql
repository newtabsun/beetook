-- 057 · Marketplace becomes listings + chat only.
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

COMMIT;
NOTIFY pgrst, 'reload schema';
