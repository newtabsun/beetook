-- Nine more gift videos; the last gifts that were only an emoji go off sale (their history stays).
INSERT INTO public.app_9e1318caf6_gift_catalog (id, name, emoji, coins, tier, sort_order, art) VALUES
  ('street_racer', 'Street Racer', '🏍️', 12000, 4, 12000, '{"src":"street_racer_1","r":1.221,"fx":"hero","glow":"#4CC9F0","video":true}'),
  ('speed_king', 'Speed King', '🏁', 13500, 4, 13500, '{"src":"speed_king_1","r":0.901,"fx":"hero","glow":"#FF4D4D","video":true}'),
  ('luxury_car', 'Luxury Car', '🚘', 16800, 4, 16800, '{"src":"luxury_car_1","r":1.035,"fx":"royal","glow":"#C9D6FF","video":true}'),
  ('city_bus', 'City Bus', '🚌', 24000, 4, 24000, '{"src":"city_bus_1","r":1.251,"fx":"hero","glow":"#4C8DFF","video":true}'),
  ('village_home', 'Village Home', '🛖', 28000, 4, 28000, '{"src":"village_home_1","r":1.422,"fx":"royal","glow":"#FFC56B","video":true}'),
  ('dream_villa', 'Dream Villa', '🏡', 35000, 5, 35000, '{"src":"dream_villa_1","r":1.24,"fx":"royal","glow":"#FFD9A0","video":true}'),
  ('super_yacht', 'Super Yacht', '🛥️', 37500, 5, 37500, '{"src":"super_yacht_1","r":1.135,"fx":"sail","glow":"#6FD3FF","video":true}'),
  ('express_train', 'Express Train', '🚄', 40000, 5, 40000, '{"src":"express_train_1","r":1.604,"fx":"hero","glow":"#FF5A5A","video":true}'),
  ('rainbow_jet', 'Rainbow Jet', '✈️', 50000, 5, 50000, '{"src":"rainbow_jet_1","r":1.157,"fx":"royal","glow":"#FFD158","video":true}')
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, emoji = EXCLUDED.emoji, coins = EXCLUDED.coins, tier = EXCLUDED.tier,
  sort_order = EXCLUDED.sort_order, art = EXCLUDED.art, active = true;

UPDATE public.app_9e1318caf6_gift_catalog SET active = false WHERE active AND art IS NULL;
