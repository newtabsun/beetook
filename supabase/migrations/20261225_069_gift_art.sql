-- 069 · Gifts with their own pictures.
-- art: {"src": file name in public/gifts, "r": height / width, "fx": how it moves, "ribbon": [centre x, centre y, width, degrees]} or NULL (emoji gift).
-- The first six replace six emoji gifts of the same or a similar price. Replaced gifts are only taken off sale:
-- old gift history, totals and names stay. Prices are still read by the server only (gift_price). Idempotent.
BEGIN;

ALTER TABLE public.app_9e1318caf6_gift_catalog ADD COLUMN IF NOT EXISTS art jsonb;

INSERT INTO public.app_9e1318caf6_gift_catalog (id, name, emoji, coins, tier, sort_order, art) VALUES
  ('adey_flower', 'Adey Flower', '🌼',   10, 1,   10, '{"src":"adey_flower_1","r":1.51,"fx":"bloom"}'),
  ('coffee_cup',  'Coffee',      '☕',   25, 1,   25, '{"src":"coffee_1","r":1.082,"fx":"steam"}'),
  ('love_hearts', 'Love Hearts', '💕',   99, 2,   99, '{"src":"love_hearts_1","r":1.25,"fx":"beat"}'),
  ('honey',       'Honey',       '🍯',  700, 3,  700, '{"src":"honey_1","r":0.725,"fx":"honey","ribbon":[0.47,0.8,0.4,-7]}'),
  ('hero',        'Hero',        '🦁', 1500, 3, 1500, '{"src":"hero_1","r":0.665,"fx":"hero","ribbon":[0.5,0.838,0.42,-6]}'),
  ('on_fire',     'On Fire',     '🔥', 2500, 3, 2500, '{"src":"on_fire_1","r":0.999,"fx":"fire","ribbon":[0.5,0.8,0.46,-5]}')
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, emoji = EXCLUDED.emoji, tier = EXCLUDED.tier, sort_order = EXCLUDED.sort_order, art = EXCLUDED.art;

UPDATE public.app_9e1318caf6_gift_catalog SET active = false WHERE id IN ('rose', 'coffee', 'bee', 'aurora', 'trophy', 'nebula');

NOTIFY pgrst, 'reload schema';
COMMIT;
