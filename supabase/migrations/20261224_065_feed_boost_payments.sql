-- 065: feed ranking by engagement + consistency, boosts that reach people quickly, and store-only payments on Android.
-- Only adds functions and replaces three existing ones; no table is changed and no row is deleted.

-- 1) Scores (cron, every 10 minutes) ------------------------------------------------------------------------------
-- quality     = how people react, per viewer: watched to the end, watched again, liked, commented, shared, saved.
--               Few viewers = pulled towards an average video, so one friend's like cannot make a video "viral".
-- consistency = the creator: on how many of the last 28 days they posted, and how good their recent videos are.
-- velocity    = full watches, comments and shares of the last 24 hours, so a video that is catching on now climbs at once.
-- A good video also fades more slowly than a weak one. The creator's own views and reactions never count.
create or replace function public.app_9e1318caf6_refresh_post_scores()
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  with live as (
    select p.id, p.user_id, p.publish_at from app_9e1318caf6_posts p
     where p.status in ('published', 'scheduled') and p.publish_at <= now() and p.publish_at > now() - interval '90 days'
  ),
  per_viewer as (
    -- one row per viewer: the best watch counts once, however often the same person comes back
    select e.post_id, e.user_id,
      max(case when e.completed then 1.0 when e.duration_ms > 0 then least(1.0, e.watch_ms::numeric / e.duration_ms) end) done,
      max(case when e.duration_ms > 0 and e.watch_ms >= e.duration_ms * 1.5 then 1 when e.duration_ms > 0 then 0 end) again
    from app_9e1318caf6_view_events e join live l on l.id = e.post_id
    where e.user_id <> l.user_id and e.created_at > now() - interval '30 days'
    group by e.post_id, e.user_id
  ),
  watch as (select post_id, count(done) n, coalesce(sum(done), 0) done, coalesce(sum(again), 0) again from per_viewer group by post_id),
  people as (
    select l.id,
      (select count(*) from app_9e1318caf6_post_views v where v.post_id = l.id and v.user_id <> l.user_id) views,
      (select count(*) from app_9e1318caf6_likes k where k.post_id = l.id and k.user_id <> l.user_id) likes,
      (select count(distinct c.user_id) from app_9e1318caf6_comments c where c.post_id = l.id and c.user_id <> l.user_id) comments,
      (select count(distinct s.user_id) from app_9e1318caf6_shares s where s.post_id = l.id and s.user_id <> l.user_id) shares,
      (select count(*) from app_9e1318caf6_saves s where s.post_id = l.id and s.user_id <> l.user_id) saves,
      (select count(distinct e.user_id) from app_9e1318caf6_view_events e where e.post_id = l.id and e.user_id <> l.user_id and e.completed and e.created_at > now() - interval '24 hours')
      + 3 * (select count(distinct c.user_id) from app_9e1318caf6_comments c where c.post_id = l.id and c.user_id <> l.user_id and c.created_at > now() - interval '24 hours')
      + 4 * (select count(distinct s.user_id) from app_9e1318caf6_shares s where s.post_id = l.id and s.user_id <> l.user_id and s.created_at > now() - interval '24 hours')
        fresh
    from live l
  ),
  rated as (
    select l.id, l.user_id, l.publish_at, h.views, h.fresh,
      (coalesce(w.done, 0) + 8 * 0.45) / (coalesce(w.n, 0) + 8) completion,
      (coalesce(w.again, 0) + 8 * 0.10) / (coalesce(w.n, 0) + 8) again,
      least(1, ((h.likes + 8 * 0.08) / (greatest(h.views, h.likes) + 8)) / 0.30) likes,
      least(1, ((h.comments + 8 * 0.02) / (greatest(h.views, h.comments) + 8)) / 0.10) comments,
      least(1, ((h.shares + 8 * 0.01) / (greatest(h.views, h.shares) + 8)) / 0.06) shares,
      least(1, ((h.saves + 8 * 0.02) / (greatest(h.views, h.saves) + 8)) / 0.10) saves
    from live l join people h on h.id = l.id left join watch w on w.post_id = l.id
  ),
  judged as (
    select r.*, 0.40 * r.completion + 0.10 * least(1, r.again / 0.4) + 0.20 * r.likes + 0.12 * r.comments + 0.12 * r.shares + 0.06 * r.saves quality
    from rated r
  ),
  creator as (
    -- days, not posts: ten uploads on one day count as one day
    select j.user_id,
      0.6 * least(1, count(distinct (j.publish_at at time zone 'UTC')::date) filter (where j.publish_at > now() - interval '28 days') / 12.0)
      + 0.4 * least(1, (avg(j.quality) filter (where j.publish_at > now() - interval '28 days')) / 0.5) steady
    from judged j group by j.user_id
  )
  insert into app_9e1318caf6_post_scores(post_id, score, completion, views, updated_at)
  select j.id,
    ( j.quality * (1 + 0.35 * coalesce(c.steady, 0))
        * power(0.5::numeric, (extract(epoch from now() - j.publish_at) / 3600.0 / (36 + 132 * j.quality))::numeric)
      + 0.30 * least(1, ln(1 + j.fresh) / ln(41::numeric)) )::real,
    j.completion::real, j.views::int, now()
  from judged j left join creator c on c.user_id = j.user_id
  on conflict (post_id) do update set score = excluded.score, completion = excluded.completion,
    views = excluded.views, updated_at = excluded.updated_at;
end $function$;

-- 2) Boosts that are still owed to me -----------------------------------------------------------------------------
-- Used at app open and again while scrolling, so a boost started a minute ago reaches people who are already in the app.
create or replace function public.app_9e1318caf6_boost_due(p_exclude uuid[] default '{}', p_limit integer default 2)
returns table(post_id uuid, slot integer) language sql stable security definer set search_path to 'public' as $function$
  with due as (
    select c.id cid, c.post_id, p.user_id author, c.goal, c.delivered, c.started_at,
      exists (select 1 from app_9e1318caf6_view_events e where e.post_id = c.post_id and e.user_id = auth.uid()) seen
    from app_9e1318caf6_boost_campaigns c join app_9e1318caf6_posts p on p.id = c.post_id
    where c.status = 'active' and c.expires_at > now()
      and c.user_id is distinct from auth.uid() and c.owner_id is distinct from auth.uid()
      and not (c.post_id = any (coalesce(p_exclude, '{}')))
      and p.status in ('published', 'scheduled') and p.publish_at <= now()
      and app_9e1318caf6_can_view_post(p.user_id, p.privacy)
      and coalesce(p.stream_status, 'ready') <> 'error'
      and case c.kind
        when 'views' then not exists (select 1 from app_9e1318caf6_post_views v where v.post_id = c.post_id and v.user_id = auth.uid())
        when 'likes' then not exists (select 1 from app_9e1318caf6_likes l where l.post_id = c.post_id and l.user_id = auth.uid())
        when 'comments' then not exists (select 1 from app_9e1318caf6_comments m where m.post_id = c.post_id and m.user_id = auth.uid())
        else not exists (select 1 from app_9e1318caf6_boost_reach r join app_9e1318caf6_boost_campaigns c2 on c2.id = r.campaign_id
                          where c2.owner_id = c.owner_id and c2.kind = c.kind and c2.status = 'active' and r.user_id = auth.uid()) end
      -- somebody who watched it without liking, commenting or opening the profile is asked again after a day, not on every open
      and (c.kind = 'views' or not exists (select 1 from app_9e1318caf6_view_events e
             where e.post_id = c.post_id and e.user_id = auth.uid() and e.created_at > now() - interval '24 hours'))
  ),
  one as ( -- one video per creator at a time; the boost that is furthest from its goal goes first
    select distinct on (author) d.* from due d
    order by author, seen, (goal - delivered)::real / greatest(goal, 1) desc, started_at, cid
  )
  select o.post_id, (row_number() over (order by o.seen, (o.goal - o.delivered)::real / greatest(o.goal, 1) desc, o.started_at, o.cid))::int
  from one o order by 2 limit least(greatest(coalesce(p_limit, 2), 0), 4)
$function$;

-- 3) For You, next page -------------------------------------------------------------------------------------------
-- The app sends the videos it already has (p_exclude), so pages never overlap or skip while scores change.
-- Unseen first: 60% best scored, 20% from people I follow, 20% new videos that still need their first viewers.
-- When everything was seen, videos come back in the order of score and of how long ago they were watched.
create or replace function public.app_9e1318caf6_feed_next(p_exclude uuid[] default '{}', p_limit integer default 8)
returns setof app_9e1318caf6_posts language sql stable security definer set search_path to 'public' as $function$
  with pool as (
    select p.id, p.user_id, p.publish_at, coalesce(s.score, 0.25) score, coalesce(s.views, 0) views,
      (select max(e.created_at) from app_9e1318caf6_view_events e where e.post_id = p.id and e.user_id = auth.uid()) seen_at,
      exists (select 1 from app_9e1318caf6_follows f where f.follower_id = auth.uid() and f.following_id = p.user_id) fol
    from app_9e1318caf6_posts p left join app_9e1318caf6_post_scores s on s.post_id = p.id
    where p.status in ('published', 'scheduled') and p.publish_at <= now()
      and not (p.id = any (coalesce(p_exclude, '{}')))
      and app_9e1318caf6_can_view_post(p.user_id, p.privacy)
      and coalesce(p.stream_status, 'ready') <> 'error'
  ),
  worth as (
    select x.*, x.seen_at is not null seen,
      case when x.seen_at is null then x.score
           else x.score * (1 - power(0.5::float8, extract(epoch from now() - x.seen_at) / 172800.0))::real end worth,
      case when x.publish_at > now() - interval '72 hours' and x.views < 30 then 'new' when x.fol then 'follow' else 'rank' end bucket
    from pool x
  ),
  placed as (
    select w.*, row_number() over (partition by w.user_id order by w.seen, w.worth desc, w.publish_at desc) nth from worth w
  ),
  mixed as (
    -- the 2nd, 3rd ... video of the same creator moves back, so one account never fills the screen
    select m.*, m.rn / case m.bucket when 'rank' then 0.6 else 0.2 end + (m.nth - 1) * 3 pos
    from (select q.*, row_number() over (partition by q.seen, q.bucket order by q.worth desc, q.publish_at desc) rn from placed q) m
  ),
  due as (select d.post_id, d.slot from app_9e1318caf6_boost_due(p_exclude, 1) d),
  pick as (
    select d.post_id id, 0 grp, d.slot::float8 ord from due d
    union all
    (select o.id, 1, row_number() over (order by o.seen, o.pos, o.worth desc, o.publish_at desc)::float8
       from mixed o where not exists (select 1 from due d where d.post_id = o.id)
      order by 3 limit least(greatest(coalesce(p_limit, 8), 1), 20))
  )
  select p.* from pick k join app_9e1318caf6_posts p on p.id = k.id order by k.grp, k.ord
$function$;

revoke all on function public.app_9e1318caf6_boost_due(uuid[], integer) from public;
revoke all on function public.app_9e1318caf6_feed_next(uuid[], integer) from public;
grant execute on function public.app_9e1318caf6_boost_due(uuid[], integer) to anon, authenticated;
grant execute on function public.app_9e1318caf6_feed_next(uuid[], integer) to anon, authenticated;

-- 4) Android sells coins through Google Play only -----------------------------------------------------------------
-- The Android app sends "x-client-platform: android" with every request. A Chapa or USDT order from there is refused here,
-- on the server, whatever the app shows. Everything else in this function is unchanged.
do $guard$
declare src text; marker text := 'idem := coalesce(nullif(trim(p_idempotency), '''')';
begin
  src := pg_get_functiondef('public.app_9e1318caf6_purchase_create(text, text, text, numeric)'::regprocedure);
  if position('x-client-platform' in src) > 0 then return; end if;
  if position(marker in src) = 0 then raise exception 'purchase_create changed: marker not found'; end if;
  src := replace(src, marker,
    'IF p_provider <> ''google_play'' AND lower(coalesce(nullif(current_setting(''request.headers'', true), '''')::json->>''x-client-platform'', '''')) = ''android'' THEN'
    || ' RAISE EXCEPTION ''Please pay with Google Play in the Android app''; END IF;' || chr(10) || '  ' || marker);
  execute src;
end $guard$;

select public.app_9e1318caf6_refresh_post_scores();
