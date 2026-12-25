-- Desu (AI host): settings, knowledge notes, answer cache, usage numbers and open questions.
-- Additive: the Edge Function that is live today keeps working with it.

create table if not exists app_9e1318caf6_ai_host_settings (
  one boolean primary key default true check (one),
  enabled boolean not null default true,
  voice boolean not null default true,
  daily_free int not null default 5 check (daily_free between 0 and 500),
  daily_guest int not null default 5 check (daily_guest between 0 and 100),
  daily_total int not null default 300 check (daily_total between 0 and 1000000),
  updated_at timestamptz not null default now()
);
insert into app_9e1318caf6_ai_host_settings(one) values (true) on conflict do nothing;

create table if not exists app_9e1318caf6_ai_host_notes (
  id bigint generated always as identity primary key,
  title text not null check (char_length(title) between 1 and 80),
  body text not null check (char_length(body) between 1 and 1200),
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
-- Common questions: the finished answer with its voice, so asking Google again is not needed.
create table if not exists app_9e1318caf6_ai_host_cache (
  key text primary key, question text not null, reply text not null, audio jsonb,
  hits int not null default 0, created_at timestamptz not null default now(), last_at timestamptz not null default now()
);
-- One row per answer, without any user: speed and cost only.
create table if not exists app_9e1318caf6_ai_host_turns (
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  kind text not null, guest boolean not null, ok boolean not null, model text, first_ms int, total_ms int,
  in_tokens int not null default 0, out_tokens int not null default 0, voice_tokens int not null default 0, usd numeric(12,6) not null default 0
);
create index if not exists app_9e1318caf6_ai_host_turns_at on app_9e1318caf6_ai_host_turns(at desc);
-- Bee Took questions Desu could not answer. No user is stored here.
create table if not exists app_9e1318caf6_ai_host_gaps (
  key text primary key, question text not null, asks int not null default 1, done boolean not null default false,
  first_at timestamptz not null default now(), last_at timestamptz not null default now()
);
create index if not exists app_9e1318caf6_ai_host_messages_user on app_9e1318caf6_ai_host_messages(user_key, id desc);

do $$ declare t text; begin
  foreach t in array array['settings','notes','cache','turns','gaps'] loop
    execute format('alter table app_9e1318caf6_ai_host_%s enable row level security', t);
    execute format('revoke all on app_9e1318caf6_ai_host_%s from anon, authenticated', t);
    execute format('grant all on app_9e1318caf6_ai_host_%s to service_role', t);
  end loop;
end $$;

-- Everything the function needs before it asks the model, in one call: settings, notes, the last messages and the daily count.
create or replace function app_9e1318caf6_ai_host_begin(p_user_key text, p_ip_key text, p_day date, p_count boolean)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare s app_9e1318caf6_ai_host_settings; lim int; n int; total int; guest boolean := p_user_key not like 'u:%'; why text := null;
begin
  select * into s from app_9e1318caf6_ai_host_settings where one;
  lim := case when guest then s.daily_guest else s.daily_free end;
  if not s.enabled then why := 'paused';
  elsif p_count then
    insert into app_9e1318caf6_ai_host_usage as u(user_key, day, count) select '*', p_day, 1 where s.daily_total > 0
      on conflict (user_key, day) do update set count = u.count + 1 where u.count < s.daily_total returning count into total;
    if total is null then why := 'busy';
    else
      insert into app_9e1318caf6_ai_host_usage as u(user_key, day, count) select p_user_key, p_day, 1 where lim > 0
        on conflict (user_key, day) do update set count = u.count + 1 where u.count < lim returning count into n;
      if n is null then why := 'limit';
      -- A guest who clears the app gets a new id; the same internet address still has a ceiling.
      elsif guest and p_ip_key <> '' then
        insert into app_9e1318caf6_ai_host_usage as u(user_key, day, count) values (p_ip_key, p_day, 1)
          on conflict (user_key, day) do update set count = u.count + 1 where u.count < greatest(s.daily_guest * 6, 1) returning count into total;
        if total is null then
          why := 'limit'; update app_9e1318caf6_ai_host_usage set count = count - 1 where user_key = p_user_key and day = p_day;
        end if;
      end if;
      if why is not null then update app_9e1318caf6_ai_host_usage set count = greatest(0, count - 1) where user_key = '*' and day = p_day; end if;
    end if;
  end if;
  return jsonb_build_object('stop', why, 'left', greatest(0, lim - coalesce(n, lim)), 'limit', lim, 'voice', s.voice,
    'notes', coalesce((select string_agg('- ' || title || ': ' || body, E'\n' order by id) from (select * from app_9e1318caf6_ai_host_notes where enabled order by id limit 40) x), ''),
    'notes_at', coalesce((select extract(epoch from max(updated_at))::bigint from app_9e1318caf6_ai_host_notes), 0) || ':' || (select count(*) from app_9e1318caf6_ai_host_notes where enabled),
    'history', coalesce((select jsonb_agg(jsonb_build_object('role', role, 'text', left(text, 500)) order by id) from
      (select id, role, text from app_9e1318caf6_ai_host_messages where user_key = p_user_key and created_at > now() - interval '12 hours' order by id desc limit 6) h), '[]'::jsonb),
    'known', exists (select 1 from app_9e1318caf6_ai_host_messages where user_key = p_user_key));
end $$;

-- Stores the turn. A failed answer is given back to the person's daily count.
create or replace function app_9e1318caf6_ai_host_finish(p_user_key text, p_ip_key text, p_day date, p_user_text text, p_reply text, p_turn jsonb, p_gap text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare ok boolean := coalesce((p_turn->>'ok')::boolean, false); k text;
begin
  if ok then
    if coalesce(trim(p_user_text), '') <> '' then insert into app_9e1318caf6_ai_host_messages(user_key, role, text) values (p_user_key, 'user', left(trim(p_user_text), 2000)); end if;
    if coalesce(trim(p_reply), '') <> '' then insert into app_9e1318caf6_ai_host_messages(user_key, role, text) values (p_user_key, 'assistant', left(trim(p_reply), 4000)); end if;
  elsif coalesce((p_turn->>'counted')::boolean, false) then
    update app_9e1318caf6_ai_host_usage set count = greatest(0, count - 1) where day = p_day and user_key in ('*', p_user_key, nullif(p_ip_key, ''));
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

create or replace function app_9e1318caf6_ai_host_cached(p_key text)
returns jsonb language sql security definer set search_path to 'public' as $$
  update app_9e1318caf6_ai_host_cache set hits = hits + 1, last_at = now() where key = p_key and created_at > now() - interval '14 days'
  returning jsonb_build_object('reply', reply, 'audio', audio) $$;
create or replace function app_9e1318caf6_ai_host_cache_put(p_key text, p_question text, p_reply text, p_audio jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  insert into app_9e1318caf6_ai_host_cache(key, question, reply, audio) values (p_key, left(p_question, 300), p_reply, p_audio)
    on conflict (key) do update set reply = excluded.reply, audio = excluded.audio, created_at = now(), last_at = now();
  delete from app_9e1318caf6_ai_host_cache where key in (select key from app_9e1318caf6_ai_host_cache order by last_at desc offset 150);
end $$;

do $$ declare f text; begin
  foreach f in array array['ai_host_begin(text,text,date,boolean)','ai_host_finish(text,text,date,text,text,jsonb,text)','ai_host_cached(text)','ai_host_cache_put(text,text,text,jsonb)'] loop
    execute 'revoke all on function app_9e1318caf6_' || f || ' from public, anon, authenticated';
    execute 'grant execute on function app_9e1318caf6_' || f || ' to service_role';
  end loop;
end $$;

-- ---- admin ----
create or replace function app_9e1318caf6_adm_ai_host()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare d date := (now() at time zone 'Africa/Addis_Ababa')::date;
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'one' from app_9e1318caf6_ai_host_settings s where one),
    'today', app_9e1318caf6_ai_host_sum(d, d), 'week', app_9e1318caf6_ai_host_sum(d - 6, d), 'month', app_9e1318caf6_ai_host_sum(d - 29, d),
    'notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.id desc) from app_9e1318caf6_ai_host_notes n), '[]'::jsonb),
    'gaps', coalesce((select jsonb_agg(to_jsonb(g)) from (select key, question, asks, last_at from app_9e1318caf6_ai_host_gaps where not done order by asks desc, last_at desc limit 50) g), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(to_jsonb(c)) from (select question, hits from app_9e1318caf6_ai_host_cache where hits > 0 order by hits desc limit 10) c), '[]'::jsonb));
end $$;
create or replace function app_9e1318caf6_ai_host_sum(a date, b date)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'people', (select count(distinct user_key) from app_9e1318caf6_ai_host_usage where day between a and b and count > 0 and user_key <> '*' and user_key not like 'ip:%' and user_key not like 't:%'),
    'answers', count(*) filter (where ok and kind <> 'tts'), 'cached', count(*) filter (where ok and kind = 'cached'), 'failed', count(*) filter (where not ok),
    'usd', coalesce(sum(usd), 0), 'voice_sec', coalesce(sum(voice_tokens), 0) / 25,
    'first_ms', coalesce((percentile_cont(0.5) within group (order by first_ms) filter (where ok and kind not in ('cached','tts')))::int, 0),
    'total_ms', coalesce((percentile_cont(0.5) within group (order by total_ms) filter (where ok and kind not in ('cached','tts')))::int, 0))
  from app_9e1318caf6_ai_host_turns where at >= a::timestamp at time zone 'Africa/Addis_Ababa' and at < (b + 1)::timestamp at time zone 'Africa/Addis_Ababa' $$;
create or replace function app_9e1318caf6_adm_ai_host_set(p jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  update app_9e1318caf6_ai_host_settings set enabled = coalesce((p->>'enabled')::boolean, enabled), voice = coalesce((p->>'voice')::boolean, voice),
    daily_free = coalesce((p->>'daily_free')::int, daily_free), daily_guest = coalesce((p->>'daily_guest')::int, daily_guest),
    daily_total = coalesce((p->>'daily_total')::int, daily_total), updated_at = now() where one;
end $$;
create or replace function app_9e1318caf6_adm_ai_host_note(p_id bigint, p_title text, p_body text, p_enabled boolean, p_gap text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  if coalesce(trim(p_title), '') = '' or coalesce(trim(p_body), '') = '' then raise exception 'Write a title and the answer'; end if;
  if p_id is null then insert into app_9e1318caf6_ai_host_notes(title, body, enabled) values (left(trim(p_title), 80), left(trim(p_body), 1200), coalesce(p_enabled, true));
  else update app_9e1318caf6_ai_host_notes set title = left(trim(p_title), 80), body = left(trim(p_body), 1200), enabled = coalesce(p_enabled, enabled), updated_at = now() where id = p_id; end if;
  if p_gap is not null then update app_9e1318caf6_ai_host_gaps set done = true where key = p_gap; end if;
  delete from app_9e1318caf6_ai_host_cache where true; -- old answers may be wrong now
end $$;
create or replace function app_9e1318caf6_adm_ai_host_drop(p_note bigint, p_gap text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  if p_note is not null then delete from app_9e1318caf6_ai_host_notes where id = p_note; delete from app_9e1318caf6_ai_host_cache where true; end if;
  if p_gap is not null then update app_9e1318caf6_ai_host_gaps set done = true where key = p_gap; end if;
end $$;
revoke all on function app_9e1318caf6_ai_host_sum(date, date) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['adm_ai_host()','adm_ai_host_set(jsonb)','adm_ai_host_note(bigint,text,text,boolean,text)','adm_ai_host_drop(bigint,text)'] loop
    execute 'revoke all on function app_9e1318caf6_' || f || ' from public, anon';
    execute 'grant execute on function app_9e1318caf6_' || f || ' to authenticated';
  end loop;
end $$;
