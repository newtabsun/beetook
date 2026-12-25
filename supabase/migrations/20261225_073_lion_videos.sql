-- 073 · Three more gifts with transparent videos. Idempotent.
INSERT INTO public.app_9e1318caf6_gift_catalog (id, name, emoji, coins, tier, sort_order, art) VALUES
  ('royal_march', 'Royal March', '👑', 5500, 4, 5500, '{"src":"royal_march_1","r":1.406,"fx":"royal","glow":"#FFC35A","video":true}'),
  ('lion_battle', 'Lion Battle', '🥊', 6500, 4, 6500, '{"src":"lion_battle_1","r":1.167,"fx":"hero","glow":"#FFB04D","video":true}'),
  ('lion_pride',  'Lion Pride',  '🦁', 7999, 4, 7999, '{"src":"lion_pride_1","r":1.181,"fx":"royal","glow":"#FFC35A","video":true}')
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, emoji = EXCLUDED.emoji, coins = EXCLUDED.coins, tier = EXCLUDED.tier,
  sort_order = EXCLUDED.sort_order, art = EXCLUDED.art, active = true;
