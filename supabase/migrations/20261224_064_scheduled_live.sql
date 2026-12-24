-- Upload & Schedule Live: permitted users broadcast a video file as a live. Closed for everybody until an administrator opens it
-- (rl_config.enabled) AND a broadcast server has reported in. Every rule (permission, payment, daily limit) lives here; the app and
-- the broadcast server only ask. Times are stored in UTC; the daily limit counts days of East Africa Time.

alter table public.app_9e1318caf6_live_rooms add column if not exists recorded boolean not null default false;

create table if not exists public.app_9e1318caf6_rl_config (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,
  server_url text, server_seen_at timestamptz,
  max_file_mb int not null default 3000 check (max_file_mb between 10 and 20000),
  max_minutes int not null default 180 check (max_minutes between 1 and 720),
  max_videos int not null default 5 check (max_videos between 1 and 100)
);
insert into public.app_9e1318caf6_rl_config(id) values (1) on conflict do nothing;

-- A grant is never edited in place: a change closes the old row and adds a new one, so the table itself is the history.
create table if not exists public.app_9e1318caf6_rl_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.app_9e1318caf6_profiles(id) on delete cascade, -- null = everybody
  kind text not null check (kind in ('free','paid','block')),
  price bigint, days int, daily_minutes int check (daily_minutes between 1 and 1440), -- null = no daily limit
  note text, active boolean not null default true,
  created_by uuid, created_at timestamptz not null default now(), closed_by uuid, closed_at timestamptz,
  check (kind <> 'paid' or (price between 1 and 100000000 and days between 1 and 3650))
);
create unique index if not exists app_9e1318caf6_rl_grants_one on public.app_9e1318caf6_rl_grants (coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid)) where active;

-- What was bought is copied here, so later price or limit changes never touch it.
create table if not exists public.app_9e1318caf6_rl_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_9e1318caf6_profiles(id) on delete cascade,
  grant_id uuid references public.app_9e1318caf6_rl_grants(id) on delete set null,
  coins bigint not null, days int not null, daily_minutes int,
  created_at timestamptz not null default now(), expires_at timestamptz not null,
  revoked_at timestamptz, revoked_by uuid, refunded bigint not null default 0
);
create index if not exists app_9e1318caf6_rl_purchases_user on public.app_9e1318caf6_rl_purchases (user_id, expires_at desc);

create table if not exists public.app_9e1318caf6_rl_videos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_9e1318caf6_profiles(id) on delete cascade,
  name text not null, bytes bigint not null, uploaded bigint not null default 0,
  status text not null default 'uploading' check (status in ('uploading','processing','ready','failed','deleted')),
  progress int not null default 0, seconds int, error text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists app_9e1318caf6_rl_videos_user on public.app_9e1318caf6_rl_videos (user_id, created_at desc);

create table if not exists public.app_9e1318caf6_rl_streams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_9e1318caf6_profiles(id) on delete cascade,
  video_id uuid not null references public.app_9e1318caf6_rl_videos(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120), category text not null default 'Talk', cover_url text,
  starts_at timestamptz not null, status text not null default 'scheduled' check (status in ('scheduled','live','ended','cancelled')),
  room_id uuid, started_at timestamptz, ended_at timestamptz, end_reason text, stop_reason text,
  ticked_at timestamptz, warned boolean not null default false, created_at timestamptz not null default now()
);
create index if not exists app_9e1318caf6_rl_streams_due on public.app_9e1318caf6_rl_streams (status, starts_at);
create index if not exists app_9e1318caf6_rl_streams_user on public.app_9e1318caf6_rl_streams (user_id, created_at desc);

create table if not exists public.app_9e1318caf6_rl_usage (
  user_id uuid not null references public.app_9e1318caf6_profiles(id) on delete cascade,
  stream_id uuid not null references public.app_9e1318caf6_rl_streams(id) on delete cascade,
  day date not null, seconds numeric not null default 0, primary key (user_id, day, stream_id)
);

-- No direct access for anybody: only the functions below.
do $$ declare t text; begin
  foreach t in array array['config','grants','purchases','videos','streams','usage'] loop
    execute format('alter table public.app_9e1318caf6_rl_%s enable row level security', t);
    execute format('revoke all on public.app_9e1318caf6_rl_%s from anon, authenticated', t);
  end loop;
end $$;

-- A recorded live is run by the server alone: its owner cannot turn it into something else (or take the label off) from the app.
create or replace function public.app_9e1318caf6_rl_room_guard() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
begin
  if auth.uid() is null then return new; end if; -- the server
  if tg_op = 'INSERT' then new.recorded := false; return new; end if;
  new.recorded := old.recorded;
  if old.recorded and coalesce(current_setting('app.adm_ok', true), '') <> '1' then
    new.is_live := old.is_live; new.host_seen_at := old.host_seen_at; new.ended_at := old.ended_at;
    new.mode := old.mode; new.layout := old.layout; new.paused := old.paused;
  end if;
  return new;
end $function$;
drop trigger if exists app_9e1318caf6_rl_room_guard on public.app_9e1318caf6_live_rooms;
create trigger app_9e1318caf6_rl_room_guard before insert or update on public.app_9e1318caf6_live_rooms
  for each row execute function public.app_9e1318caf6_rl_room_guard();

create or replace function public.app_9e1318caf6_rl_day(p timestamptz default now()) returns date
language sql immutable as $$ select (p at time zone 'Africa/Addis_Ababa')::date $$;

/* The one place that decides. Order: closed service > block > personal free > bought access > personal paid offer >
   free for everybody > paid offer for everybody. A personal grant always hides the one for everybody. */
create or replace function public.app_9e1318caf6_rl_access(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
declare c app_9e1318caf6_rl_config; g app_9e1318caf6_rl_grants; b app_9e1318caf6_rl_purchases; used numeric; lim int; ok boolean := false; src text; offer jsonb;
begin
  select * into c from app_9e1318caf6_rl_config where id = 1;
  select * into g from app_9e1318caf6_rl_grants where active and user_id = p_user;
  if not found then select * into g from app_9e1318caf6_rl_grants where active and user_id is null; end if;
  if not coalesce(c.enabled, false) or p_user is null then return jsonb_build_object('visible', false, 'allowed', false, 'why', 'closed'); end if;
  if g.kind = 'block' then return jsonb_build_object('visible', false, 'allowed', false, 'why', 'blocked'); end if;
  select * into b from app_9e1318caf6_rl_purchases where user_id = p_user and revoked_at is null and expires_at > now() order by expires_at desc limit 1;
  if g.kind = 'free' and (g.user_id is not null or b.id is null) then ok := true; src := 'free'; lim := g.daily_minutes;
  elsif b.id is not null then ok := true; src := 'paid'; lim := b.daily_minutes;
  elsif g.kind = 'paid' then offer := jsonb_build_object('id', g.id, 'price', g.price, 'days', g.days, 'daily_minutes', g.daily_minutes); end if;
  select coalesce(sum(seconds), 0) into used from app_9e1318caf6_rl_usage where user_id = p_user and day = app_9e1318caf6_rl_day();
  return jsonb_build_object('visible', ok or offer is not null, 'allowed', ok, 'why', case when ok then 'ok' when offer is not null then 'pay' else 'none' end,
    'source', src, 'expires_at', case when src = 'paid' then b.expires_at end, 'daily_minutes', lim, 'used_s', floor(used),
    'left_s', case when ok and lim is not null then greatest(0, floor(lim * 60 - used)) end, 'offer', offer,
    'server_url', c.server_url, 'server_on', coalesce(c.server_seen_at > now() - interval '2 minutes', false),
    'max_file_mb', c.max_file_mb, 'max_minutes', c.max_minutes, 'max_videos', c.max_videos);
end $function$;

-- ---- user ----
create or replace function public.app_9e1318caf6_rl_my() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
declare me uuid := auth.uid(); a jsonb := app_9e1318caf6_rl_access(me);
begin
  if not (a->>'visible')::boolean then return a; end if;
  return a || jsonb_build_object(
    'videos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'bytes', bytes, 'uploaded', uploaded, 'status', status, 'progress', progress, 'seconds', seconds, 'error', error, 'created_at', created_at) order by created_at desc)
      from app_9e1318caf6_rl_videos where user_id = me and status <> 'deleted'), '[]'),
    'streams', coalesce((select jsonb_agg(x) from (select s.id, s.video_id, s.title, s.category, s.cover_url, s.starts_at, s.status, s.room_id, s.started_at, s.ended_at, s.end_reason, v.name video, v.seconds
      from app_9e1318caf6_rl_streams s join app_9e1318caf6_rl_videos v on v.id = s.video_id where s.user_id = me order by (s.status in ('live','scheduled')) desc, coalesce(s.started_at, s.starts_at) desc limit 30) x), '[]'));
end $function$;

create or replace function public.app_9e1318caf6_rl_need(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
declare a jsonb := app_9e1318caf6_rl_access(p_user);
begin
  if p_user is null then raise exception 'Please sign in first'; end if;
  if not (a->>'allowed')::boolean then
    raise exception '%', case a->>'why' when 'pay' then 'Buy access first' when 'blocked' then 'Scheduled live is blocked for your account' else 'Scheduled live is not open for your account' end;
  end if;
  return a;
end $function$;

/* p_price is what the user saw: if the offer changed meanwhile nothing is charged. The lock and the "already have access" check
   make a double tap or a repeated request cost nothing. */
create or replace function public.app_9e1318caf6_rl_buy(p_offer uuid, p_price bigint) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare me uuid := auth.uid(); a jsonb; o jsonb; e timestamptz;
begin
  if me is null then raise exception 'Please sign in first'; end if;
  perform pg_advisory_xact_lock(hashtextextended('rl_buy:' || me, 0));
  a := app_9e1318caf6_rl_access(me); o := a->'offer';
  if (a->>'allowed')::boolean then return a; end if;
  if o is null or o = 'null'::jsonb then raise exception 'This offer is no longer available'; end if;
  if (o->>'id')::uuid is distinct from p_offer or (o->>'price')::bigint is distinct from p_price then raise exception 'The offer has changed. Please check it again'; end if;
  perform app_9e1318caf6_spend(me, p_price, 'scheduled_live', 'Scheduled live access', (o->>'days') || ' days');
  e := now() + make_interval(days => (o->>'days')::int);
  insert into app_9e1318caf6_rl_purchases(user_id, grant_id, coins, days, daily_minutes, expires_at)
    values (me, p_offer, p_price, (o->>'days')::int, (o->>'daily_minutes')::int, e);
  return app_9e1318caf6_rl_access(me);
end $function$;

create or replace function public.app_9e1318caf6_rl_video_new(p_name text, p_bytes bigint, p_rights boolean) returns uuid
language plpgsql security definer set search_path to 'public' as $function$
declare me uuid := auth.uid(); a jsonb := app_9e1318caf6_rl_need(me); v uuid;
begin
  if not coalesce(p_rights, false) then raise exception 'Confirm that you may broadcast this video'; end if;
  if not (a->>'server_on')::boolean then raise exception 'The broadcast server is offline. Try again later'; end if;
  if coalesce(p_name, '') !~* '\.(mp4|mov|m4v|mkv|webm)$' then raise exception 'Use an MP4, MOV, MKV or WebM video'; end if;
  if coalesce(p_bytes, 0) < 1000 then raise exception 'This file is empty'; end if;
  if p_bytes > (a->>'max_file_mb')::bigint * 1048576 then raise exception 'The file is too large (max % MB)', a->>'max_file_mb'; end if;
  perform pg_advisory_xact_lock(hashtextextended('rl_video:' || me, 0));
  if (select count(*) from app_9e1318caf6_rl_videos where user_id = me and status in ('uploading','processing','ready')) >= (a->>'max_videos')::int then
    raise exception 'Delete an old video first (max %)', a->>'max_videos'; end if;
  insert into app_9e1318caf6_rl_videos(user_id, name, bytes) values (me, left(p_name, 200), p_bytes) returning id into v;
  return v;
end $function$;

create or replace function public.app_9e1318caf6_rl_video_delete(p_id uuid) returns void
language plpgsql security definer set search_path to 'public' as $function$
begin
  if exists (select 1 from app_9e1318caf6_rl_streams where video_id = p_id and user_id = auth.uid() and status = 'live') then raise exception 'Stop the live first'; end if;
  update app_9e1318caf6_rl_streams set status = 'cancelled', ended_at = now(), end_reason = 'Video deleted' where video_id = p_id and user_id = auth.uid() and status = 'scheduled';
  update app_9e1318caf6_rl_videos set status = 'deleted', updated_at = now() where id = p_id and user_id = auth.uid();
end $function$;

-- p_id null = new. p_starts null = now.
create or replace function public.app_9e1318caf6_rl_schedule(p_id uuid, p_video uuid, p_title text, p_category text, p_cover text, p_starts timestamptz) returns uuid
language plpgsql security definer set search_path to 'public' as $function$
declare me uuid := auth.uid(); a jsonb := app_9e1318caf6_rl_need(me); r uuid; t timestamptz := greatest(coalesce(p_starts, now()), now());
begin
  if not exists (select 1 from app_9e1318caf6_rl_videos where id = p_video and user_id = me and status = 'ready') then raise exception 'This video is not ready yet'; end if;
  if t > now() + interval '60 days' then raise exception 'Choose a time within 60 days'; end if;
  if (a->>'expires_at') is not null and t > (a->>'expires_at')::timestamptz then raise exception 'Your access ends before that time'; end if;
  if coalesce(trim(p_cover), '') = '' then raise exception 'Add a cover photo'; end if;
  if p_id is null then
    if (select count(*) from app_9e1318caf6_rl_streams where user_id = me and status = 'scheduled') >= 20 then raise exception 'You already have 20 scheduled lives'; end if;
    insert into app_9e1318caf6_rl_streams(user_id, video_id, title, category, cover_url, starts_at)
      values (me, p_video, left(coalesce(nullif(trim(p_title), ''), 'Live'), 120), left(coalesce(nullif(p_category, ''), 'Talk'), 40), p_cover, t) returning id into r;
  else
    update app_9e1318caf6_rl_streams set video_id = p_video, title = left(coalesce(nullif(trim(p_title), ''), 'Live'), 120), category = left(coalesce(nullif(p_category, ''), 'Talk'), 40), cover_url = p_cover, starts_at = t
      where id = p_id and user_id = me and status = 'scheduled' returning id into r;
    if r is null then raise exception 'Only a live that has not started can be changed'; end if;
  end if;
  return r;
end $function$;

-- Cancel (not started) or stop (running): the server sees it at its next check, within seconds.
create or replace function public.app_9e1318caf6_rl_stop(p_id uuid) returns void
language sql security definer set search_path to 'public' as $function$
  update app_9e1318caf6_rl_streams set status = case when status = 'scheduled' then 'cancelled' else status end,
         ended_at = case when status = 'scheduled' then now() end, stop_reason = 'Stopped by the owner', end_reason = case when status = 'scheduled' then 'Cancelled' end
   where id = p_id and user_id = auth.uid() and status in ('scheduled', 'live');
$function$;

-- ---- administrator ----
create or replace function public.app_9e1318caf6_adm_rl() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'config', (select to_jsonb(c) || jsonb_build_object('server_on', coalesce(server_seen_at > now() - interval '2 minutes', false)) from app_9e1318caf6_rl_config c),
    'grants', coalesce((select jsonb_agg(x) from (select g.*, p.username, p.public_id from app_9e1318caf6_rl_grants g left join app_9e1318caf6_profiles p on p.id = g.user_id order by g.active desc, g.user_id nulls first, g.created_at desc limit 100) x), '[]'),
    'purchases', coalesce((select jsonb_agg(x) from (select b.*, p.username, p.public_id from app_9e1318caf6_rl_purchases b join app_9e1318caf6_profiles p on p.id = b.user_id order by b.created_at desc limit 100) x), '[]'),
    'usage', coalesce((select jsonb_agg(x) from (select u.day, u.user_id, p.username, floor(sum(u.seconds)) seconds from app_9e1318caf6_rl_usage u join app_9e1318caf6_profiles p on p.id = u.user_id where u.day > app_9e1318caf6_rl_day() - 14 group by 1, 2, 3 order by 1 desc, 4 desc limit 100) x), '[]'),
    'streams', coalesce((select jsonb_agg(x) from (select s.id, s.title, s.status, s.starts_at, s.started_at, s.room_id, s.user_id, p.username, v.name video from app_9e1318caf6_rl_streams s join app_9e1318caf6_profiles p on p.id = s.user_id join app_9e1318caf6_rl_videos v on v.id = s.video_id where s.status in ('live','scheduled') order by s.status, s.starts_at limit 100) x), '[]'));
end $function$;

create or replace function public.app_9e1318caf6_adm_rl_config(p_enabled boolean, p_max_file_mb int, p_max_minutes int) returns void
language plpgsql security definer set search_path to 'public' as $function$
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  update app_9e1318caf6_rl_config set enabled = coalesce(p_enabled, enabled), max_file_mb = coalesce(p_max_file_mb, max_file_mb), max_minutes = coalesce(p_max_minutes, max_minutes) where id = 1;
end $function$;

-- p_kind null = take the grant away. p_user null = the grant for everybody.
create or replace function public.app_9e1318caf6_adm_rl_grant(p_user uuid, p_kind text, p_price bigint, p_days int, p_daily_minutes int, p_note text) returns void
language plpgsql security definer set search_path to 'public' as $function$
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  if p_kind = 'paid' and (coalesce(p_price, 0) < 1 or coalesce(p_days, 0) < 1) then raise exception 'Enter the price and the number of days'; end if;
  if p_kind = 'block' and p_user is null then raise exception 'Choose a user to block, or close the service'; end if;
  perform pg_advisory_xact_lock(hashtextextended('rl_grant', 0));
  update app_9e1318caf6_rl_grants set active = false, closed_by = auth.uid(), closed_at = now() where active and user_id is not distinct from p_user;
  if p_kind is null then return; end if;
  insert into app_9e1318caf6_rl_grants(user_id, kind, price, days, daily_minutes, note, created_by)
    values (p_user, p_kind, case when p_kind = 'paid' then p_price end, case when p_kind = 'paid' then p_days end, case when p_kind <> 'block' then p_daily_minutes end, nullif(trim(p_note), ''), auth.uid());
end $function$;

-- Ends access that was bought. With p_refund the unused part of the time is paid back.
create or replace function public.app_9e1318caf6_adm_rl_purchase_revoke(p_id uuid, p_refund boolean) returns bigint
language plpgsql security definer set search_path to 'public' as $function$
declare b app_9e1318caf6_rl_purchases; back bigint := 0;
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  select * into b from app_9e1318caf6_rl_purchases where id = p_id for update;
  if not found or b.revoked_at is not null or b.expires_at <= now() then raise exception 'This access is not active'; end if;
  if p_refund then
    back := floor(b.coins * extract(epoch from b.expires_at - now()) / (b.days * 86400.0));
    if back > 0 then perform app_9e1318caf6_credit(b.user_id, back, 'scheduled_live', 'Scheduled live refund', 'Unused days', 'purchased'); end if;
  end if;
  update app_9e1318caf6_rl_purchases set revoked_at = now(), revoked_by = auth.uid(), refunded = back where id = b.id;
  return back;
end $function$;

create or replace function public.app_9e1318caf6_adm_rl_stop(p_id uuid) returns void
language plpgsql security definer set search_path to 'public' as $function$
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  update app_9e1318caf6_rl_streams set stop_reason = 'Stopped by Bee Took', status = case when status = 'scheduled' then 'cancelled' else status end,
         ended_at = case when status = 'scheduled' then now() end, end_reason = case when status = 'scheduled' then 'Stopped by Bee Took' end
   where id = p_id and status in ('scheduled', 'live');
end $function$;

-- ---- broadcast server (service key only) ----
-- Says hello, starts what is due and lists everything that must be running now. Called every few seconds and at every start of the server.
create or replace function public.app_9e1318caf6_rl_w_sync(p_url text) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare s record; a jsonb; r uuid;
begin
  update app_9e1318caf6_rl_config set server_url = p_url, server_seen_at = now() where id = 1;
  for s in select x.*, v.status vs from app_9e1318caf6_rl_streams x join app_9e1318caf6_rl_videos v on v.id = x.video_id
            where x.status = 'scheduled' and x.starts_at <= now() order by x.starts_at for update of x skip locked loop
    a := app_9e1318caf6_rl_access(s.user_id);
    if not (a->>'allowed')::boolean or s.vs <> 'ready' or coalesce((a->>'left_s')::int, 1) <= 0 or s.starts_at < now() - interval '6 hours' or app_9e1318caf6_blocked('live', s.user_id) is not null then
      update app_9e1318caf6_rl_streams set status = 'ended', ended_at = now(), end_reason = case when s.vs <> 'ready' then 'The video is not available' when app_9e1318caf6_blocked('live', s.user_id) is not null then 'Going live is blocked' when not (a->>'allowed')::boolean then 'No access any more' when s.starts_at < now() - interval '6 hours' then 'The broadcast server was offline' else 'Daily limit reached' end where id = s.id;
      insert into app_9e1318caf6_notifications(user_id, actor_id, kind, text) select s.user_id, null, 'admin', E'Scheduled live not started\n' || (select end_reason from app_9e1318caf6_rl_streams where id = s.id);
      continue;
    end if;
    -- One programme at a time, like a TV channel: the next one takes over from the one that runs.
    update app_9e1318caf6_rl_streams set stop_reason = 'The next programme started' where user_id = s.user_id and status = 'live' and stop_reason is null;
    insert into app_9e1318caf6_live_rooms(host_id, title, category, cover_url, mode, layout, recorded) values (s.user_id, s.title, s.category, s.cover_url, 'video', 'fullscreen', true) returning id into r;
    update app_9e1318caf6_rl_streams set status = 'live', room_id = r, started_at = now(), ticked_at = now() where id = s.id;
  end loop;
  return jsonb_build_object(
    'live', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'user_id', user_id, 'video_id', video_id, 'room_id', room_id, 'started_ms', floor(extract(epoch from started_at) * 1000))) from app_9e1318caf6_rl_streams where status = 'live'), '[]'),
    'deleted', coalesce((select jsonb_agg(id) from app_9e1318caf6_rl_videos where status = 'deleted' or (status = 'uploading' and updated_at < now() - interval '2 days') or (status = 'failed' and updated_at < now() - interval '1 day')), '[]'),
    'max_minutes', (select max_minutes from app_9e1318caf6_rl_config), 'now_ms', floor(extract(epoch from clock_timestamp()) * 1000));
end $function$;

-- One broadcast says "still on air". Adds the time since the last call to today's use and answers whether it may go on.
create or replace function public.app_9e1318caf6_rl_w_tick(p_id uuid) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare s app_9e1318caf6_rl_streams; a jsonb; o app_9e1318caf6_live_rooms; t timestamptz := clock_timestamp(); f timestamptz; mid timestamptz; why text; lft int;
begin
  select * into s from app_9e1318caf6_rl_streams where id = p_id for update;
  if not found or s.status <> 'live' then return jsonb_build_object('go', false, 'why', 'ended'); end if;
  f := greatest(s.ticked_at, t - interval '30 seconds'); -- time while the server was down is not counted
  mid := (app_9e1318caf6_rl_day(t)::timestamp) at time zone 'Africa/Addis_Ababa';
  if f < mid then
    insert into app_9e1318caf6_rl_usage as u values (s.user_id, s.id, app_9e1318caf6_rl_day(f), extract(epoch from mid - f)) on conflict (user_id, day, stream_id) do update set seconds = u.seconds + excluded.seconds;
    f := mid; s.warned := false;
  end if;
  insert into app_9e1318caf6_rl_usage as u values (s.user_id, s.id, app_9e1318caf6_rl_day(t), extract(epoch from t - f)) on conflict (user_id, day, stream_id) do update set seconds = u.seconds + excluded.seconds;
  a := app_9e1318caf6_rl_access(s.user_id); lft := (a->>'left_s')::int;
  select * into o from app_9e1318caf6_live_rooms where id = s.room_id;
  why := case when s.stop_reason is not null then s.stop_reason when o.id is null or o.removed_reason is not null then 'Removed by Bee Took'
    when app_9e1318caf6_blocked('live', s.user_id) is not null then 'Going live is blocked' when not (a->>'allowed')::boolean then 'No access any more' when not exists (select 1 from app_9e1318caf6_rl_videos where id = s.video_id and status = 'ready') then 'The video is not available' when lft <= 0 then 'Daily limit reached' end;
  if why is not null then
    update app_9e1318caf6_rl_streams set status = 'ended', ended_at = t, ticked_at = t, end_reason = why where id = s.id;
    update app_9e1318caf6_live_rooms set is_live = false, ended_at = t where id = s.room_id and is_live;
    if why not in ('Stopped by the owner', 'The next programme started') then
      insert into app_9e1318caf6_notifications(user_id, actor_id, kind, text) values (s.user_id, null, 'admin', E'Your scheduled live ended\n' || why);
    end if;
    return jsonb_build_object('go', false, 'why', why);
  end if;
  if lft <= 600 and not s.warned then
    s.warned := true;
    insert into app_9e1318caf6_notifications(user_id, actor_id, kind, text) values (s.user_id, null, 'admin', E'Daily live time is running out\nYour scheduled live stops in about ' || greatest(1, round(lft / 60.0)) || ' min');
  end if;
  update app_9e1318caf6_rl_streams set ticked_at = t, warned = s.warned where id = s.id;
  update app_9e1318caf6_live_rooms set host_seen_at = t, is_live = true, ended_at = null where id = s.room_id;
  return jsonb_build_object('go', true, 'left_s', lft);
end $function$;

create or replace function public.app_9e1318caf6_rl_w_video(p_id uuid, p_user uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare v app_9e1318caf6_rl_videos;
begin
  -- p_user given = an upload request of that user: it must be his file, still being uploaded, and he must still have access.
  select * into v from app_9e1318caf6_rl_videos where id = p_id and (p_user is null or user_id = p_user);
  if not found then return null; end if;
  if p_user is not null then perform app_9e1318caf6_rl_need(p_user); end if;
  if p_patch is not null and v.status <> 'deleted' then
    update app_9e1318caf6_rl_videos set uploaded = coalesce((p_patch->>'uploaded')::bigint, uploaded), status = coalesce(p_patch->>'status', status), progress = coalesce((p_patch->>'progress')::int, progress),
      seconds = coalesce((p_patch->>'seconds')::int, seconds), error = case when p_patch ? 'error' then p_patch->>'error' else error end, updated_at = now() where id = p_id returning * into v;
    if v.status = 'ready' and p_patch->>'status' = 'ready' then
      insert into app_9e1318caf6_notifications(user_id, actor_id, kind, text) values (v.user_id, null, 'admin', E'Your video is ready\n' || v.name || ' can go live now');
    end if;
  end if;
  return to_jsonb(v);
end $function$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure::text n, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname ~ '^app_9e1318caf6_(rl_|adm_rl)' loop
    execute 'revoke all on function ' || f.n || ' from public, anon, authenticated';
    if f.proname ~ '_(rl_my|rl_buy|rl_video_new|rl_video_delete|rl_schedule|rl_stop|adm_rl|adm_rl_config|adm_rl_grant|adm_rl_purchase_revoke|adm_rl_stop)$' then execute 'grant execute on function ' || f.n || ' to authenticated'; end if;
    if f.proname ~ '_rl_w_' then execute 'grant execute on function ' || f.n || ' to service_role'; end if;
  end loop;
end $$;
notify pgrst, 'reload schema';
