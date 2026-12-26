-- Luxury Car: a new video of a car that belongs to no brand. Same gift, same price.
UPDATE public.app_9e1318caf6_gift_catalog SET art = art || '{"src":"luxury_car_2","r":1.099}' WHERE id = 'luxury_car';
