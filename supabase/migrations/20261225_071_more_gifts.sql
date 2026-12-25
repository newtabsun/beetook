-- 071 · Eleven more picture gifts. The gifts named after places all cost the same. Idempotent.
BEGIN;

INSERT INTO public.app_9e1318caf6_gift_catalog (id, name, emoji, coins, tier, sort_order, art) VALUES
  ('my_honor', 'My Honor', '♦️', 1300, 3, 1300, '{"src":"my_honor_1","r":0.945,"fx":"hero","glow":"#FF6C7B"}'),
  ('my_gentle_one', 'My Gentle One', '🤍', 1740, 3, 1740, '{"src":"my_gentle_one_1","r":1.0,"fx":"love","glow":"#96D2FF"}'),
  ('gojjam_hero', 'Gojjam Hero', '🛡️', 2000, 3, 2000, '{"src":"gojjam_hero_1","r":0.978,"fx":"rise","glow":"#FFDA75"}'),
  ('gondar_hero', 'Gondar Hero', '🏰', 2000, 3, 2000, '{"src":"gondar_hero_1","r":0.911,"fx":"hero","glow":"#FFCB9D"}'),
  ('gojjam_beauty', 'Gojjam Beauty', '🦚', 2000, 3, 2000, '{"src":"gojjam_beauty_1","r":1.038,"fx":"petals","glow":"#FFDA73"}'),
  ('gondar_beauty', 'Gondar Beauty', '👸', 2000, 3, 2000, '{"src":"gondar_beauty_1","r":0.741,"fx":"royal","glow":"#FFA0D3"}'),
  ('sheger_beauty', 'Sheger Beauty', '🌆', 2000, 3, 2000, '{"src":"sheger_beauty_1","r":0.855,"fx":"dream","glow":"#41A0FF","ribbon":[0.47,0.81,0.24,-4]}'),
  ('sheger_star', 'Sheger Star', '🏙️', 2000, 3, 2000, '{"src":"sheger_star_1","r":0.864,"fx":"shine","glow":"#FFAC63","ribbon":[0.47,0.81,0.24,-5]}'),
  ('damot_warrior', 'Damot Warrior', '⚔️', 2000, 3, 2000, '{"src":"damot_warrior_1","r":1.018,"fx":"punch","glow":"#FF924A"}'),
  ('wollo_beauty', 'Wollo Beauty', '🌙', 2000, 3, 2000, '{"src":"wollo_beauty_1","r":1.036,"fx":"petals","glow":"#FFB370"}'),
  ('wollo_hero', 'Wollo Hero', '⛰️', 2000, 3, 2000, '{"src":"wollo_hero_1","r":0.892,"fx":"rise","glow":"#FFE48C"}')
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, emoji = EXCLUDED.emoji, coins = EXCLUDED.coins, tier = EXCLUDED.tier,
  sort_order = EXCLUDED.sort_order, art = EXCLUDED.art, active = true;

COMMIT;
