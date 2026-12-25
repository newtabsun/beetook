-- Desu: extra answers paid with coins, more free answers for VIP, and a free mode for times when the AI service costs nothing.
-- Additive: works with the ai-host function that is live, which already reports paid answers.

alter table app_9e1318caf6_ai_host_settings
  add column if not exists daily_vip int not null default 20 check (daily_vip between 0 and 500),
  add column if not exists free_mode boolean not null default false,
  add column if not exists packs jsonb not null default '[{"n":10,"coins":200},{"n":30,"coins":500},{"n":100,"coins":1500}]';

-- Bought answers. They never expire. Changed only by the functions below.
create table if not exists app_9e1318caf6_ai_host_credits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  answers int not null default 0 check (answers >= 0),
  updated_at timestamptz not null default now()
);
alter table app_9e1318caf6_ai_host_credits enable row level security;
revoke all on app_9e1318caf6_ai_host_credits from anon, authenticated;
grant all on app_9e1318caf6_ai_host_credits to service_role;

/* Order of use: free answers of the day → bought answers.
   Free mode: nobody pays and no bought answer is used up; 50 a day per user keeps one person from using everything.
   The daily ceiling protects the owner from the cost of free answers; people who bought answers are not stopped by it. */
create or replace function app_9e1318caf6_ai_host_begin(p_user_key text, p_ip_key text, p_day date, p_count boolean)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare s app_9e1318caf6_ai_host_settings; lim int; n int; ok int; guest boolean := p_user_key not like 'u:%'; uid uuid; own int := 0; paid boolean := false; why text := null;
begin
  select * into s from app_9e1318caf6_ai_host_settings where one;
  if not guest then
    uid := substr(p_user_key, 3)::uuid;
    select answers into own from app_9e1318caf6_ai_host_credits where user_id = uid; own := coalesce(own, 0);
  end if;
  lim := case when guest then s.daily_guest
    when s.free_mode then greatest(s.daily_free, 50)
    when exists (select 1 from app_9e1318caf6_wallets where user_id = uid and vip_expires_at > now()) then greatest(s.daily_free, s.daily_vip)
    else s.daily_free end;
  if not s.enabled then why := 'paused';
  elsif p_count then
    insert into app_9e1318caf6_ai_host_usage as u(user_key, day, count) select p_user_key, p_day, 1 where lim > 0
      on conflict (user_key, day) do update set count = u.count + 1 where u.count < lim returning count into n;
    if n is null then
      if not guest and not s.free_mode then
        update app_9e1318caf6_ai_host_credits set answers = answers - 1, updated_at = now() where user_id = uid and answers > 0 returning answers into ok;
      end if;
      if ok is null then why := 'limit'; else paid := true; own := ok; end if;
    else
      -- A guest who clears the app gets a new id; the same internet address still has a ceiling.
      if guest and p_ip_key <> '' then
        insert into app_9e1318caf6_ai_host_usage as u(user_key, day, count) values (p_ip_key, p_day, 1)
          on conflict (user_key, day) do update set count = u.count + 1 where u.count < greatest(s.daily_guest * 6, 1) returning count into ok;
        if ok is null then why := 'limit'; end if;
      end if;
      if why is null then
        ok := null;
        insert into app_9e1318caf6_ai_host_usage as u(user_key, day, count) select '*', p_day, 1 where s.daily_total > 0 or own > 0
          on conflict (user_key, day) do update set count = u.count + 1 where u.count < s.daily_total or own > 0 returning count into ok;
        if ok is null then
          why := 'busy';
          if guest and p_ip_key <> '' then update app_9e1318caf6_ai_host_usage set count = greatest(0, count - 1) where user_key = p_ip_key and day = p_day; end if;
        end if;
      end if;
      if why is not null then update app_9e1318caf6_ai_host_usage set count = greatest(0, count - 1) where user_key = p_user_key and day = p_day; n := null; end if;
    end if;
  else
    select count into n from app_9e1318caf6_ai_host_usage where user_key = p_user_key and day = p_day; n := coalesce(n, 0);
  end if;
  return jsonb_build_object('stop', why, 'left', greatest(0, lim - coalesce(n, lim)), 'limit', lim, 'paid', paid, 'credits', own, 'voice', s.voice,
    'notes', coalesce((select string_agg('- ' || title || ': ' || body, E'\n' order by id) from (select * from app_9e1318caf6_ai_host_notes where enabled order by id limit 40) x), ''),
    'notes_at', coalesce((select extract(epoch from max(updated_at))::bigint from app_9e1318caf6_ai_host_notes), 0) || ':' || (select count(*) from app_9e1318caf6_ai_host_notes where enabled),
    'history', coalesce((select jsonb_agg(jsonb_build_object('role', role, 'text', left(text, 500)) order by id) from
      (select id, role, text from app_9e1318caf6_ai_host_messages where user_key = p_user_key and created_at > now() - interval '12 hours' order by id desc limit 6) h), '[]'::jsonb),
    'known', exists (select 1 from app_9e1318caf6_ai_host_messages where user_key = p_user_key));
end $$;

-- A failed answer is given back: a bought one to the bought answers, a free one to the count of the day.
create or replace function app_9e1318caf6_ai_host_finish(p_user_key text, p_ip_key text, p_day date, p_user_text text, p_reply text, p_turn jsonb, p_gap text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare ok boolean := coalesce((p_turn->>'ok')::boolean, false); k text;
begin
  if ok then
    if coalesce(trim(p_user_text), '') <> '' then insert into app_9e1318caf6_ai_host_messages(user_key, role, text) values (p_user_key, 'user', left(trim(p_user_text), 2000)); end if;
    if coalesce(trim(p_reply), '') <> '' then insert into app_9e1318caf6_ai_host_messages(user_key, role, text) values (p_user_key, 'assistant', left(trim(p_reply), 4000)); end if;
  elsif coalesce((p_turn->>'counted')::boolean, false) then
    if coalesce((p_turn->>'paid')::boolean, false) then
      update app_9e1318caf6_ai_host_credits set answers = answers + 1, updated_at = now() where user_id = substr(p_user_key, 3)::uuid;
    else
      update app_9e1318caf6_ai_host_usage set count = greatest(0, count - 1) where day = p_day and user_key in ('*', p_user_key, nullif(p_ip_key, ''));
    end if;
  end if;
  insert into app_9e1318caf6_ai_host_turns(kind, guest, ok, model, first_ms, total_ms, in_tokens, out_tokens, voice_tokens, usd)
    values (coalesce(p_turn->>'kind', 'text'), p_user_key not like 'u:%', ok, p_turn->>'model', (p_turn->>'first_ms')::int, (p_turn->>'total_ms')::int,
      coalesce((p_turn->>'in')::int, 0), coalesce((p_turn->>'out')::int, 0), coalesce((p_turn->>'voice')::int, 0), coalesce((p_turn->>'usd')::numeric, 0));
  k := left(lower(regexp_replace(trim(coalesce(p_gap, '')), '\s+', ' ', 'g')), 300);
  if char_length(k) >= 6 then
    insert into app_9e1318caf6_ai_host_gaps as g(key, question) values (k, left(trim(p_gap), 300))
      on conflict (key) do update set asks = g.asks + 1, last_at = now(), done = false;
  end if;
  if random() < 0.01 then
    delete from app_9e1318caf6_ai_host_turns where at < now() - interval '90 days';
    delete from app_9e1318caf6_ai_host_messages where created_at < now() - interval '90 days';
    delete from app_9e1318caf6_ai_host_usage where day < current_date - 60;
    delete from app_9e1318caf6_ai_host_gaps where done and last_at < now() - interval '60 days';
  end if;
end $$;

-- What the person can buy, and what they have.
create or replace function app_9e1318caf6_ai_host_offer()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare s app_9e1318caf6_ai_host_settings; me uuid := auth.uid();
begin
  if me is null then raise exception 'not authenticated'; end if;
  select * into s from app_9e1318caf6_ai_host_settings where one;
  return jsonb_build_object('packs', case when s.enabled and not s.free_mode then s.packs else '[]'::jsonb end, 'daily_vip', s.daily_vip,
    'vip', exists (select 1 from app_9e1318caf6_wallets where user_id = me and vip_expires_at > now()),
    'credits', coalesce((select answers from app_9e1318caf6_ai_host_credits where user_id = me), 0),
    'coins', coalesce((select purchased_balance + earnings_balance from app_9e1318caf6_wallets where user_id = me), 0));
end $$;

-- p_coins is the price the person saw and agreed to: when it was changed meanwhile, nothing is taken.
create or replace function app_9e1318caf6_ai_host_buy(p_n int, p_coins int)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare s app_9e1318caf6_ai_host_settings; me uuid := auth.uid(); r json; have int;
begin
  if me is null then raise exception 'not authenticated'; end if;
  select * into s from app_9e1318caf6_ai_host_settings where one;
  if not s.enabled then raise exception 'Desu is resting. Please come back later.'; end if;
  if s.free_mode then raise exception 'Desu is free right now. No coins needed.'; end if;
  if not exists (select 1 from jsonb_array_elements(s.packs) x where (x->>'n')::int = p_n and (x->>'coins')::int = p_coins) then
    raise exception 'The price has changed. Please look again.'; end if;
  r := app_9e1318caf6_spend(me, p_coins::bigint, 'desu', 'Desu answers', p_n || ' answers');
  insert into app_9e1318caf6_ai_host_credits as c(user_id, answers) values (me, p_n)
    on conflict (user_id) do update set answers = c.answers + p_n, updated_at = now() returning answers into have;
  return jsonb_build_object('credits', have, 'coins', (r->>'coins')::bigint);
end $$;
revoke all on function app_9e1318caf6_ai_host_offer() from public, anon;
revoke all on function app_9e1318caf6_ai_host_buy(int, int) from public, anon;
grant execute on function app_9e1318caf6_ai_host_offer() to authenticated;
grant execute on function app_9e1318caf6_ai_host_buy(int, int) to authenticated;

-- ---- admin ----
create or replace function app_9e1318caf6_ai_host_sum(a date, b date)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'people', (select count(distinct user_key) from app_9e1318caf6_ai_host_usage where day between a and b and count > 0 and user_key <> '*' and user_key not like 'ip:%' and user_key not like 't:%'),
    'answers', count(*) filter (where ok and kind <> 'tts'), 'cached', count(*) filter (where ok and kind = 'cached'), 'failed', count(*) filter (where not ok),
    'usd', coalesce(sum(usd), 0), 'voice_sec', coalesce(sum(voice_tokens), 0) / 25,
    'coins', (select coalesce(sum(amount), 0) from app_9e1318caf6_wallet_txns where category = 'desu' and kind = 'out'
      and created_at >= a::timestamp at time zone 'Africa/Addis_Ababa' and created_at < (b + 1)::timestamp at time zone 'Africa/Addis_Ababa'),
    'first_ms', coalesce((percentile_cont(0.5) within group (order by first_ms) filter (where ok and kind not in ('cached','tts')))::int, 0),
    'total_ms', coalesce((percentile_cont(0.5) within group (order by total_ms) filter (where ok and kind not in ('cached','tts')))::int, 0))
  from app_9e1318caf6_ai_host_turns where at >= a::timestamp at time zone 'Africa/Addis_Ababa' and at < (b + 1)::timestamp at time zone 'Africa/Addis_Ababa' $$;
create or replace function app_9e1318caf6_adm_ai_host_set(p jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare x jsonb;
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  if p ? 'packs' then
    if jsonb_typeof(p->'packs') <> 'array' or jsonb_array_length(p->'packs') not between 1 and 5 then raise exception 'Between 1 and 5 packs'; end if;
    for x in select * from jsonb_array_elements(p->'packs') loop
      if coalesce((x->>'n')::int, 0) not between 1 and 1000 or coalesce((x->>'coins')::int, 0) not between 1 and 1000000 then raise exception 'Every pack needs answers (1–1,000) and a price in coins'; end if;
    end loop;
    if (select count(distinct y->>'n') from jsonb_array_elements(p->'packs') y) < jsonb_array_length(p->'packs') then raise exception 'Two packs have the same number of answers'; end if;
  end if;
  update app_9e1318caf6_ai_host_settings set enabled = coalesce((p->>'enabled')::boolean, enabled), voice = coalesce((p->>'voice')::boolean, voice), free_mode = coalesce((p->>'free_mode')::boolean, free_mode),
    daily_free = coalesce((p->>'daily_free')::int, daily_free), daily_vip = coalesce((p->>'daily_vip')::int, daily_vip), daily_guest = coalesce((p->>'daily_guest')::int, daily_guest),
    daily_total = coalesce((p->>'daily_total')::int, daily_total),
    packs = case when p ? 'packs' then (select jsonb_agg(jsonb_build_object('n', (y->>'n')::int, 'coins', (y->>'coins')::int) order by (y->>'n')::int) from jsonb_array_elements(p->'packs') y) else packs end,
    updated_at = now() where one;
end $$;
