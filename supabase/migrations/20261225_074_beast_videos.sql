-- 074 · Four more gifts with transparent videos. Idempotent.
INSERT INTO public.app_9e1318caf6_gift_catalog (id, name, emoji, coins, tier, sort_order, art) VALUES
  ('tiger_roar',     'Tiger Roar',     '🐯',  4500, 3,  4500, '{"src":"tiger_roar_1","r":1.212,"fx":"royal","glow":"#FFB04D","video":true}'),
  ('tiger_battle',   'Tiger Battle',   '🐅',  4999, 3,  4999, '{"src":"tiger_battle_1","r":1.286,"fx":"hero","glow":"#FFB04D","video":true}'),
  ('elephant_march', 'Elephant March', '🐘', 10000, 4, 10000, '{"src":"elephant_march_1","r":1.263,"fx":"royal","glow":"#FFD9A0","video":true}'),
  ('fire_dragon',    'Fire Dragon',    '🐉', 11000, 4, 11000, '{"src":"fire_dragon_1","r":1.409,"fx":"fire","glow":"#FF7A2A","video":true}')
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, emoji = EXCLUDED.emoji, coins = EXCLUDED.coins, tier = EXCLUDED.tier,
  sort_order = EXCLUDED.sort_order, art = EXCLUDED.art, active = true;

-- The emoji gift of the same price goes off sale; its history stays.
UPDATE public.app_9e1318caf6_gift_catalog SET active = false WHERE id = 'phoenix';
