-- Desu: remembers which AI models are at their limit (functions live only a minute, so they cannot remember it), stored answers in one
-- quick call, and a background picture chosen by the admin. Additive: the ai-host function that is live keeps working.

create table if not exists app_9e1318caf6_ai_host_health (
  model text primary key, until timestamptz not null, why text not null default '', at timestamptz not null default now(), times int not null default 1
);
alter table app_9e1318caf6_ai_host_health enable row level security;
revoke all on app_9e1318caf6_ai_host_health from anon, authenticated;
grant all on app_9e1318caf6_ai_host_health to service_role;

alter table app_9e1318caf6_ai_host_settings add column if not exists background text check (background is null or (background like 'https://%' and char_length(background) <= 600));

-- Seconds each tired model still needs.
create or replace function app_9e1318caf6_ai_host_resting()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_object_agg(model, ceil(extract(epoch from until - now()))::int), '{}'::jsonb) from app_9e1318caf6_ai_host_health where until > now() $$;
create or replace function app_9e1318caf6_ai_host_tired(p_model text, p_seconds int, p_why text)
returns void language sql security definer set search_path to 'public' as $$
  insert into app_9e1318caf6_ai_host_health as h(model, until, why) values (left(p_model, 80), now() + make_interval(secs => least(greatest(p_seconds, 1), 86400)), left(p_why, 200))
    on conflict (model) do update set until = greatest(h.until, excluded.until), why = excluded.why, at = now(), times = h.times + 1 $$;

-- A stored answer, with everything needed to send it at once.
create or replace function app_9e1318caf6_ai_host_kept(p_key text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare s app_9e1318caf6_ai_host_settings; r jsonb;
begin
  select * into s from app_9e1318caf6_ai_host_settings where one;
  if not s.enabled then return null; end if;
  update app_9e1318caf6_ai_host_cache set hits = hits + 1, last_at = now() where key = p_key and created_at > now() - interval '14 days'
    returning jsonb_build_object('reply', reply, 'audio', case when s.voice then audio end, 'voice', s.voice) into r;
  return r;
end $$;

do $$ declare f text; begin
  foreach f in array array['ai_host_resting()','ai_host_tired(text,int,text)','ai_host_kept(text)'] loop
    execute 'revoke all on function app_9e1318caf6_' || f || ' from public, anon, authenticated';
    execute 'grant execute on function app_9e1318caf6_' || f || ' to service_role';
  end loop;
end $$;

-- How Desu's page looks; everybody may read it, guests too.
create or replace function app_9e1318caf6_ai_host_look()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('background', background) from app_9e1318caf6_ai_host_settings where one $$;
revoke all on function app_9e1318caf6_ai_host_look() from public;
grant execute on function app_9e1318caf6_ai_host_look() to anon, authenticated;

-- An empty text brings the first picture back.
create or replace function app_9e1318caf6_adm_ai_host_background(p_url text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  update app_9e1318caf6_ai_host_settings set background = nullif(trim(coalesce(p_url, '')), ''), updated_at = now() where one;
end $$;
-- What the AI service refused lately, for the owner only.
create or replace function app_9e1318caf6_adm_ai_host_health()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('model', model, 'why', why, 'at', at, 'until', until, 'now', until > now()) order by at desc) from app_9e1318caf6_ai_host_health where at > now() - interval '2 days'), '[]'::jsonb);
end $$;
do $$ declare f text; begin
  foreach f in array array['adm_ai_host_background(text)','adm_ai_host_health()'] loop
    execute 'revoke all on function app_9e1318caf6_' || f || ' from public, anon';
    execute 'grant execute on function app_9e1318caf6_' || f || ' to authenticated';
  end loop;
end $$;
