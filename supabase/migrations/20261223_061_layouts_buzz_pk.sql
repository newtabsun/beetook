-- Live: seven square seat layouts (up to 16 seats) that the host can switch while live, Buzz (paid one-line promotion of a live
-- inside the other lives) and PK battles. Nothing existing is removed; all coin movement stays in SECURITY DEFINER functions.

-- ============ 1. layouts ============
alter table public.app_9e1318caf6_live_rooms drop constraint if exists app_9e1318caf6_live_rooms_layout_check;
alter table public.app_9e1318caf6_live_rooms add constraint app_9e1318caf6_live_rooms_layout_check
  check (layout in ('fullscreen','seats','seats2','seats3','sq1','sq2','sq4','sq6','sq9','sq11','sq16'));
alter table public.app_9e1318caf6_live_seats drop constraint if exists app_9e1318caf6_live_seats_idx_check;
alter table public.app_9e1318caf6_live_seats add constraint app_9e1318caf6_live_seats_idx_check check (idx between 0 and 15);

create or replace function public.app_9e1318caf6_layout_seats(p_layout text) returns integer language sql immutable set search_path to 'public' as $function$
  select case p_layout when 'sq1' then 1 when 'sq2' then 2 when 'sq4' then 4 when 'sq6' then 6 when 'fullscreen' then 9 when 'seats2' then 9
    when 'sq9' then 9 when 'seats' then 10 when 'seats3' then 10 when 'sq11' then 11 when 'sq16' then 16 end $function$;

-- Host switches the layout of his running live. Guests keep their seat; those whose seat no longer exists move to a free one,
-- and only when there is none they go back to the audience. Returns how many went back.
create or replace function public.app_9e1318caf6_live_set_layout(p_room uuid, p_layout text)
returns integer language plpgsql security definer set search_path to 'public' as $function$
declare cap int := app_9e1318caf6_layout_seats(p_layout); g record; free int; out_n int := 0;
begin
  if cap is null then raise exception 'Unknown layout'; end if;
  perform 1 from app_9e1318caf6_live_rooms where id = p_room and host_id = auth.uid() and is_live for update;
  if not found then raise exception 'Only the host of a running live can change the layout'; end if;
  if exists (select 1 from app_9e1318caf6_game_sessions where status = 'active' and (host_room = p_room::text or opp_room = p_room::text)) then
    raise exception 'You can change the layout after the game'; end if;
  insert into app_9e1318caf6_live_seats(room_id, idx, user_id) select p_room, i, case when i = 0 then auth.uid() end from generate_series(0, 15) i on conflict do nothing;
  perform 1 from app_9e1318caf6_live_seats where room_id = p_room for update;
  for g in select * from app_9e1318caf6_live_seats where room_id = p_room and idx >= cap and user_id is not null order by idx loop
    select min(idx) into free from app_9e1318caf6_live_seats where room_id = p_room and idx between 1 and cap - 1 and user_id is null and not locked;
    update app_9e1318caf6_live_seats set user_id = null, muted = false, cam_off = false where room_id = p_room and idx = g.idx;
    if free is null then out_n := out_n + 1;
    else update app_9e1318caf6_live_seats set user_id = g.user_id, muted = g.muted, cam_off = g.cam_off where room_id = p_room and idx = free; end if;
  end loop;
  update app_9e1318caf6_live_rooms set layout = p_layout where id = p_room;
  return out_n;
end $function$;

-- ============ 2. Buzz ============
create table if not exists public.app_9e1318caf6_buzz (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  room_id uuid not null references public.app_9e1318caf6_live_rooms(id) on delete cascade,
  body text not null check (char_length(body) between 3 and 80),
  coins integer not null default 1000,
  from_earnings integer not null default 0,
  shows timestamptz[] not null,          -- start of every 10 s showing, the same moment on every phone
  ends_at timestamptz not null,
  joins integer not null default 0,
  refunded integer not null default 0,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists app_9e1318caf6_buzz_ends on public.app_9e1318caf6_buzz (ends_at);
create index if not exists app_9e1318caf6_buzz_room on public.app_9e1318caf6_buzz (room_id, created_at desc);
create index if not exists app_9e1318caf6_buzz_user on public.app_9e1318caf6_buzz (user_id);
create table if not exists public.app_9e1318caf6_buzz_joins (
  buzz_id uuid not null references public.app_9e1318caf6_buzz(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (buzz_id, user_id)
);
create index if not exists app_9e1318caf6_buzz_joins_user on public.app_9e1318caf6_buzz_joins (user_id);
alter table public.app_9e1318caf6_buzz enable row level security;
alter table public.app_9e1318caf6_buzz_joins enable row level security;
revoke all on public.app_9e1318caf6_buzz, public.app_9e1318caf6_buzz_joins from anon, authenticated;
grant select on public.app_9e1318caf6_buzz to authenticated;
drop policy if exists buzz_read on public.app_9e1318caf6_buzz;
create policy buzz_read on public.app_9e1318caf6_buzz for select to authenticated using (ends_at > now() or user_id = (select auth.uid()));
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'app_9e1318caf6_buzz') then
    alter publication supabase_realtime add table public.app_9e1318caf6_buzz;
  end if;
end $$;

-- 1000 coins = one text, shown 3 times (10 s each, at least a minute apart) in every other running live.
-- All showings of the app share one time line of 12 s slots, so two texts are never on the screen together.
create or replace function public.app_9e1318caf6_buzz_send(p_room uuid, p_text text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  me uuid := auth.uid(); t text; low text; r app_9e1318caf6_live_rooms; w json; b app_9e1318caf6_buzz;
  price constant int := 1000; slot bigint; first_slot bigint; last_slot bigint := null; picked timestamptz[] := '{}';
begin
  if me is null then raise exception 'Please sign in first'; end if;
  t := trim(regexp_replace(regexp_replace(coalesce(p_text, ''), '<[^>]*>', '', 'g'), '\s+', ' ', 'g')); low := lower(t);
  if char_length(t) < 3 then raise exception 'Write a few words first'; end if;
  if char_length(t) > 80 then raise exception 'Use at most 80 characters'; end if;
  if low ~ '(https?:|www\.|\.(com|net|org|et|me|app|io|link|ly|xyz|tk)\M|t\.me)' then raise exception 'Links are not allowed'; end if;
  if low ~ '([0-9][ ().+-]*){7,}' then raise exception 'Phone numbers are not allowed'; end if;
  if low ~ '\m(sex|sexy|porn|porno|xxx|nude|nudes|naked|escort|18\+|onlyfans)' or low ~ '(ወሲብ|ራቁት|ሴክስ|ፖርን)' then raise exception 'This text is not allowed'; end if;
  select * into r from app_9e1318caf6_live_rooms where id = p_room and is_live;
  if not found then raise exception 'This live has ended'; end if;
  if app_9e1318caf6_blocked('live', me) is not null or app_9e1318caf6_blocked('post', me) is not null then raise exception 'Your account cannot send a Buzz right now'; end if;
  if r.host_id <> me and exists (select 1 from app_9e1318caf6_live_viewers where room_id = p_room and user_id = me and kicked) then raise exception 'You were removed from this live'; end if;
  if not exists (select 1 from app_9e1318caf6_live_rooms where is_live and id <> p_room and host_seen_at > now() - interval '75 seconds') then
    raise exception 'No other live is running right now'; end if;
  perform pg_advisory_xact_lock(hashtext('app_9e1318caf6_buzz'));
  if (select count(*) from app_9e1318caf6_buzz where user_id = me and ends_at > now()) >= 3 then raise exception 'You already have 3 Buzzes waiting'; end if;
  if (select count(*) from app_9e1318caf6_buzz where room_id = p_room and ends_at > now()) >= 5 then raise exception 'This live already has 5 Buzzes waiting'; end if;
  first_slot := ceil((extract(epoch from now()) + 4) / 12)::bigint;
  for i in 1..3 loop
    slot := case when last_slot is null then first_slot else last_slot + 6 end;
    while exists (select 1 from app_9e1318caf6_buzz x, unnest(x.shows) s where x.ends_at > now() and round(extract(epoch from s) / 12)::bigint = slot) loop slot := slot + 1; end loop;
    if slot > first_slot + 300 then raise exception 'Buzz is fully booked for the next hour. Try again later.'; end if;
    picked := picked || to_timestamp(slot * 12); last_slot := slot;
  end loop;
  w := app_9e1318caf6_spend(me, price, 'live', 'Buzz', t);
  insert into app_9e1318caf6_buzz(user_id, room_id, body, coins, from_earnings, shows, ends_at)
    values (me, p_room, t, price, coalesce((w->>'from_earnings')::int, 0), picked, picked[3] + interval '10 seconds') returning * into b;
  return to_jsonb(b) || jsonb_build_object('balance', (w->>'coins')::bigint);
end $function$;

-- Gives back the showings that have not started yet (the live ended early, or an admin removed the text without refund).
create or replace function public.app_9e1318caf6_buzz_stop(p_id uuid, p_refund boolean)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare b app_9e1318caf6_buzz; kept timestamptz[]; back int; e int;
begin
  select * into b from app_9e1318caf6_buzz where id = p_id for update;
  if not found or b.ends_at <= now() then return; end if;
  select coalesce(array_agg(s order by s), '{}') into kept from unnest(b.shows) s where s <= now();
  back := case when p_refund then b.coins * (cardinality(b.shows) - cardinality(kept)) / 3 else 0 end;
  update app_9e1318caf6_buzz set shows = kept, ends_at = least(ends_at, now()), refunded = refunded + back, hidden = hidden or not p_refund where id = b.id;
  if back > 0 then
    e := (back::bigint * b.from_earnings / b.coins)::int;
    if back - e > 0 then perform app_9e1318caf6_credit(b.user_id, back - e, 'live', 'Buzz refund', 'The live ended early', 'purchased'); end if;
    if e > 0 then perform app_9e1318caf6_credit(b.user_id, e, 'live', 'Buzz refund', 'The live ended early', 'earnings'); end if;
  end if;
end $function$;

create or replace function public.app_9e1318caf6_buzz_live_ended() returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare x uuid;
begin
  for x in select id from app_9e1318caf6_buzz where room_id = new.id and ends_at > now() loop perform app_9e1318caf6_buzz_stop(x, true); end loop;
  return new;
end $function$;
drop trigger if exists app_9e1318caf6_buzz_live_ended on public.app_9e1318caf6_live_rooms;
create trigger app_9e1318caf6_buzz_live_ended after update of is_live on public.app_9e1318caf6_live_rooms
  for each row when (old.is_live and not new.is_live) execute function public.app_9e1318caf6_buzz_live_ended();

-- Somebody tapped "Join" on a Buzz: counted once per person, never the sender or the host himself.
create or replace function public.app_9e1318caf6_buzz_join(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if auth.uid() is null then return; end if;
  if not exists (select 1 from app_9e1318caf6_buzz b join app_9e1318caf6_live_rooms r on r.id = b.room_id where b.id = p_id and auth.uid() not in (b.user_id, r.host_id)) then return; end if;
  insert into app_9e1318caf6_buzz_joins values (p_id, auth.uid()) on conflict do nothing;
  if found then update app_9e1318caf6_buzz set joins = joins + 1 where id = p_id; end if;
end $function$;

create or replace function public.app_9e1318caf6_adm_buzz_hide(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  perform app_9e1318caf6_buzz_stop(p_id, false);
  update app_9e1318caf6_buzz set hidden = true where id = p_id;
end $function$;

alter table public.app_9e1318caf6_content_reports drop constraint if exists app_9e1318caf6_content_reports_kind_check;
alter table public.app_9e1318caf6_content_reports add constraint app_9e1318caf6_content_reports_kind_check
  check (kind in ('live','group','group_message','chat','video','buzz'));
create or replace function public.app_9e1318caf6_file_report(p_from uuid, p_kind text, p_target text, p_reason text, p_details text)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare
  u uuid; snap jsonb; r text := left(trim(coalesce(p_reason,'')),200); d text := nullif(left(trim(coalesce(p_details,'')),1000),'');
begin
  if r = '' then raise exception 'Choose a reason'; end if;
  if (select count(*) from app_9e1318caf6_content_reports where reporter_id = p_from and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Too many reports today. Please try again tomorrow.';
  end if;
  if p_kind = 'live' then
    select l.host_id, jsonb_build_object('title', l.title, 'image', l.cover_url, 'started_at', l.created_at, 'mode', l.mode)
      into u, snap from app_9e1318caf6_live_rooms l where l.id = p_target::uuid;
  elsif p_kind = 'video' then
    select p.user_id, jsonb_build_object('title', left(p.caption,300), 'image', p.thumbnail_url, 'post_kind', p.kind, 'posted_at', p.created_at)
      into u, snap from app_9e1318caf6_posts p where p.id = p_target::uuid;
  elsif p_kind = 'group' then
    select g.owner_id, jsonb_build_object('title', left(g.name,300), 'image', g.photo, 'members', g.member_count)
      into u, snap from app_9e1318caf6_groups g where g.id = p_target::uuid;
  elsif p_kind = 'group_message' then
    select m.user_id, jsonb_build_object('title', left(g.name,300), 'group_id', m.group_id, 'message', left(m.body,1000), 'message_kind', m.kind, 'media', m.media, 'sent_at', m.created_at)
      into u, snap from app_9e1318caf6_group_messages m join app_9e1318caf6_groups g on g.id = m.group_id
      where m.id = p_target::bigint
        and (exists (select 1 from app_9e1318caf6_group_members x where x.group_id = m.group_id and x.user_id = p_from) or app_9e1318caf6_is_group_owner(m.group_id, p_from));
  elsif p_kind = 'chat' then
    -- p_target = the other person. Only a conversation the reporter is part of; its last 20 messages go to the admins.
    u := p_target::uuid;
    select jsonb_build_object('messages', jsonb_agg(jsonb_build_object('from_reported', x.sender_id = u, 'body', left(x.body,500), 'at', x.created_at) order by x.created_at))
      into snap from (select * from app_9e1318caf6_messages m where (m.sender_id = p_from and m.recipient_id = u) or (m.sender_id = u and m.recipient_id = p_from) order by m.created_at desc limit 20) x;
    if snap is null or jsonb_typeof(snap->'messages') is distinct from 'array' then raise exception 'There is no conversation to report'; end if;
  elsif p_kind = 'buzz' then
    select b.user_id, jsonb_build_object('title', 'Buzz', 'message', b.body, 'sent_at', b.created_at)
      into u, snap from app_9e1318caf6_buzz b where b.id = p_target::uuid;
  else
    raise exception 'Unknown report type';
  end if;
  if u is null then raise exception 'This is no longer available'; end if;
  if u = p_from then raise exception 'You cannot report yourself'; end if;
  insert into app_9e1318caf6_content_reports as c (reporter_id, kind, target_id, target_user, reason, details, snapshot)
    values (p_from, p_kind, p_target, u, r, d, snap)
    on conflict (reporter_id, kind, target_id) where status = 'open'
    do update set reason = excluded.reason, details = coalesce(excluded.details, c.details), snapshot = excluded.snapshot;
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'This is no longer available';
end $function$;
create or replace function public.app_9e1318caf6_adm_reports(p_status text default 'open', p_kind text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  return coalesce((select jsonb_agg(t.j order by t.at desc) from (
    select c.created_at at, to_jsonb(c) - 'resolved_by' || jsonb_build_object(
      'reporter', case when a.id is null then null else jsonb_build_object('id',a.id,'username',a.username,'display_name',a.display_name) end,
      'reported', case when b.id is null then null else jsonb_build_object('id',b.id,'username',b.username,'display_name',b.display_name) end,
      'same_target', (select count(*) from app_9e1318caf6_content_reports x where x.kind=c.kind and x.target_id=c.target_id and x.status='open'),
      'against_user', (select count(*) from app_9e1318caf6_content_reports x where x.target_user=c.target_user),
      'exists', case c.kind
        when 'live' then exists(select 1 from app_9e1318caf6_live_rooms l where l.id::text=c.target_id and l.is_live)
        when 'video' then exists(select 1 from app_9e1318caf6_posts p where p.id::text=c.target_id)
        when 'group' then exists(select 1 from app_9e1318caf6_groups g where g.id::text=c.target_id)
        when 'group_message' then exists(select 1 from app_9e1318caf6_group_messages m where m.id::text=c.target_id)
        when 'buzz' then exists(select 1 from app_9e1318caf6_buzz z where z.id::text=c.target_id and not z.hidden)
        else true end) j
    from app_9e1318caf6_content_reports c
      left join app_9e1318caf6_profiles a on a.id=c.reporter_id left join app_9e1318caf6_profiles b on b.id=c.target_user
    where (p_status='all' or c.status=p_status) and (p_kind is null or c.kind=p_kind)
    order by c.created_at desc limit 200) t),'[]'::jsonb);
end $function$;


-- ============ 3. PK battle ============
-- A PK uses the existing invite → accept → active → finished session. There is no stake and no prize: gifts go to the creators
-- exactly as always, the battle only counts them. 1 coin of gifts = 1 point, a free cheer tap = 1 point (50 per person), and
-- everything counts double in the last 30 seconds.
create table if not exists public.app_9e1318caf6_pk_support (
  session_id uuid not null references public.app_9e1318caf6_game_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  side integer not null check (side in (0,1)),
  points bigint not null default 0,
  taps integer not null default 0,
  primary key (session_id, user_id, side)
);
create index if not exists app_9e1318caf6_pk_support_user on public.app_9e1318caf6_pk_support (user_id);
alter table public.app_9e1318caf6_pk_support enable row level security;
revoke all on public.app_9e1318caf6_pk_support from anon, authenticated;
grant select on public.app_9e1318caf6_pk_support to authenticated;
drop policy if exists pk_support_read on public.app_9e1318caf6_pk_support;
create policy pk_support_read on public.app_9e1318caf6_pk_support for select to authenticated using (true);
create index if not exists app_9e1318caf6_game_active_host on public.app_9e1318caf6_game_sessions (host_room) where status = 'active';
create index if not exists app_9e1318caf6_game_active_opp on public.app_9e1318caf6_game_sessions (opp_room) where status = 'active';

create or replace function public.app_9e1318caf6_pk_add(p_session uuid, p_side int, p_user uuid, p_points bigint, p_taps int, p_coins bigint)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  update app_9e1318caf6_game_sessions
     set host_score = host_score + case when p_side = 0 then p_points else 0 end, opp_score = opp_score + case when p_side = 1 then p_points else 0 end,
         host_support = host_support + case when p_side = 0 then p_coins else 0 end, opp_support = opp_support + case when p_side = 1 then p_coins else 0 end, updated_at = now()
   where id = p_session and status = 'active';
  insert into app_9e1318caf6_pk_support as k (session_id, user_id, side, points, taps) values (p_session, p_user, p_side, p_points, p_taps)
    on conflict (session_id, user_id, side) do update set points = k.points + excluded.points, taps = k.taps + excluded.taps;
end $function$;

create or replace function public.app_9e1318caf6_pk_gift() returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare s app_9e1318caf6_game_sessions; m int;
begin
  if new.room_id is null then return new; end if;
  select * into s from app_9e1318caf6_game_sessions
   where status = 'active' and game = 'pk' and now() >= started_at and now() < ends_at
     and ((host_room = new.room_id::text and host_id = new.recipient_id) or (opp_room = new.room_id::text and opponent_id = new.recipient_id)) limit 1;
  if not found then return new; end if;
  m := case when now() >= s.ends_at - interval '30 seconds' then 2 else 1 end;
  perform app_9e1318caf6_pk_add(s.id, case when s.host_id = new.recipient_id then 0 else 1 end, new.sender_id, new.coins * m, 0, new.coins);
  return new;
end $function$;
drop trigger if exists app_9e1318caf6_pk_gift on public.app_9e1318caf6_gifts;
create trigger app_9e1318caf6_pk_gift after insert on public.app_9e1318caf6_gifts for each row execute function public.app_9e1318caf6_pk_gift();

create or replace function public.app_9e1318caf6_pk_cheer(p_session uuid, p_side int, p_taps int)
returns integer language plpgsql security definer set search_path to 'public' as $function$
declare me uuid := auth.uid(); s app_9e1318caf6_game_sessions; used int; n int;
begin
  if me is null then raise exception 'Please sign in first'; end if;
  if p_side not in (0,1) or coalesce(p_taps,0) < 1 then raise exception 'Invalid cheer'; end if;
  select * into s from app_9e1318caf6_game_sessions where id = p_session and game = 'pk' for update;
  if not found or s.status <> 'active' or now() < s.started_at or now() >= s.ends_at then return 0; end if;
  if me in (s.host_id, s.opponent_id) then return 0; end if;
  select coalesce(sum(taps),0) into used from app_9e1318caf6_pk_support where session_id = p_session and user_id = me;
  n := least(p_taps, 50 - used);
  if n <= 0 then return 0; end if;
  perform app_9e1318caf6_pk_add(s.id, p_side, me, n * case when now() >= s.ends_at - interval '30 seconds' then 2 else 1 end, n, 0);
  return 50 - used - n;
end $function$;

create or replace function public.app_9e1318caf6_game_invite(p_game text, p_opponent uuid, p_room text, p_stake bigint, p_duration integer)
returns uuid language plpgsql security definer set search_path to 'public' as $function$
DECLARE me uuid := auth.uid(); bal bigint; sid uuid;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  IF p_game NOT IN ('pk','front-war','car-racing','motor-racing','marathon','boxing-match','shootout','number-spin','fast-tap','gift-bomb') THEN RAISE EXCEPTION 'Unknown game'; END IF;
  IF p_opponent IS NULL OR p_opponent = me THEN RAISE EXCEPTION 'Choose another player'; END IF;
  IF coalesce(p_stake, 0) < 0 OR p_stake > 1000000 THEN RAISE EXCEPTION 'Invalid stake'; END IF;
  IF p_game = 'pk' AND coalesce(p_stake, 0) <> 0 THEN RAISE EXCEPTION 'A PK battle has no stake'; END IF;
  IF coalesce(p_duration, 0) NOT BETWEEN 60 AND 3600 THEN RAISE EXCEPTION 'Duration must be 1 to 60 minutes'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app_9e1318caf6_live_rooms WHERE id::text = p_room AND host_id = me AND is_live) THEN
    RAISE EXCEPTION 'Only the host of a running live can start a game'; END IF;
  IF NOT app_9e1318caf6_game_is_reachable(p_opponent) THEN RAISE EXCEPTION 'This user is offline right now'; END IF;
  UPDATE app_9e1318caf6_game_sessions SET status = 'expired', updated_at = now() WHERE status = 'pending' AND expires_at < now();
  IF EXISTS (SELECT 1 FROM app_9e1318caf6_game_sessions WHERE status IN ('pending','active')
             AND (host_id IN (me, p_opponent) OR opponent_id IN (me, p_opponent))) THEN
    RAISE EXCEPTION 'You or this player already has a game in progress'; END IF;
  IF p_stake > 0 THEN
    INSERT INTO app_9e1318caf6_wallets(user_id) VALUES (me) ON CONFLICT DO NOTHING;
    SELECT purchased_balance + earnings_balance INTO bal FROM app_9e1318caf6_wallets WHERE user_id = me;
    IF bal < p_stake THEN RAISE EXCEPTION 'insufficient coins'; END IF;
  END IF;
  INSERT INTO app_9e1318caf6_game_sessions(game, host_id, opponent_id, host_room, stake, duration_s)
    VALUES (p_game, me, p_opponent, p_room, coalesce(p_stake, 0), p_duration) RETURNING id INTO sid;
  RETURN sid;
END $function$;
create or replace function public.app_9e1318caf6_game_settle(p_session uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
DECLARE s app_9e1318caf6_game_sessions; hd numeric; od numeric;
BEGIN
  SELECT * INTO s FROM app_9e1318caf6_game_sessions WHERE id = p_session FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Game not found'; END IF;
  IF s.status = 'pending' AND s.expires_at < now() THEN
    UPDATE app_9e1318caf6_game_sessions SET status = 'expired', updated_at = now() WHERE id = s.id RETURNING * INTO s;
  ELSIF s.status = 'active' AND NOT s.settled AND now() >= s.ends_at THEN
    IF s.game = 'pk' THEN
      hd := s.host_score; od := s.opp_score; -- counted gift by gift while it ran
    ELSE
      hd := round(app_9e1318caf6_game_distance(s.id, 0, s.ends_at), 1);
      od := round(app_9e1318caf6_game_distance(s.id, 1, s.ends_at), 1);
      UPDATE app_9e1318caf6_game_sessions SET host_score = hd, opp_score = od WHERE id = s.id;
    END IF;
    s := app_9e1318caf6_game_payout(s.id,
      CASE WHEN hd > od THEN s.host_id WHEN od > hd THEN s.opponent_id END,
      CASE WHEN hd = od THEN 'draw' ELSE 'win' END);
  END IF;
  RETURN to_jsonb(s);
END $function$;

revoke all on function public.app_9e1318caf6_buzz_stop(uuid,boolean), public.app_9e1318caf6_buzz_live_ended(), public.app_9e1318caf6_pk_gift(),
  public.app_9e1318caf6_pk_add(uuid,int,uuid,bigint,int,bigint), public.app_9e1318caf6_file_report(uuid,text,text,text,text) from public, anon, authenticated;
revoke all on function public.app_9e1318caf6_live_set_layout(uuid,text), public.app_9e1318caf6_buzz_send(uuid,text), public.app_9e1318caf6_buzz_join(uuid),
  public.app_9e1318caf6_adm_buzz_hide(uuid), public.app_9e1318caf6_pk_cheer(uuid,int,int) from public, anon;
grant execute on function public.app_9e1318caf6_live_set_layout(uuid,text), public.app_9e1318caf6_buzz_send(uuid,text), public.app_9e1318caf6_buzz_join(uuid),
  public.app_9e1318caf6_adm_buzz_hide(uuid), public.app_9e1318caf6_pk_cheer(uuid,int,int) to authenticated;
notify pgrst, 'reload schema';
