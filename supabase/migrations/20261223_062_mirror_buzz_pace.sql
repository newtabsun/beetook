-- 1) What the creator sees of himself is what everybody sees: every seat remembers whether its camera picture is mirrored.
alter table public.app_9e1318caf6_live_seats add column if not exists mirror boolean not null default false;

-- 2) Buzz: at least 30 s between two banners (was 12), so watching a live never turns into watching ads.
do $$ declare d text; n text; begin
  select pg_get_functiondef('public.app_9e1318caf6_buzz_send(uuid,text)'::regprocedure) into d;
  n := replace(replace(replace(replace(replace(d, '+ 4) / 12)', '+ 4) / 30)'), 'extract(epoch from s) / 12)', 'extract(epoch from s) / 30)'), 'slot * 12)', 'slot * 30)'), 'last_slot + 6 end', 'last_slot + 3 end'), 'first_slot + 300', 'first_slot + 120');
  if n = d and position('/ 30)' in d) = 0 then raise exception 'buzz_send has another form'; end if;
  execute n;
end $$;
notify pgrst, 'reload schema';
