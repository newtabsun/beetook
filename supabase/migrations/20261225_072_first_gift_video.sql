-- 072 · The first gift with a transparent video: Royal Lion, 4,000 coins. Idempotent.
INSERT INTO public.app_9e1318caf6_gift_catalog (id, name, emoji, coins, tier, sort_order, art) VALUES
  ('royal_lion', 'Royal Lion', '🦁', 4000, 3, 4000, '{"src":"royal_lion_1","r":1.701,"fx":"royal","glow":"#FFC35A","video":true}')
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, emoji = EXCLUDED.emoji, coins = EXCLUDED.coins, tier = EXCLUDED.tier,
  sort_order = EXCLUDED.sort_order, art = EXCLUDED.art, active = true;
