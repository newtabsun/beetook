-- Reports from everywhere (live, group chat, group message, private chat, video) in one place, read only by admins.
-- Nobody can read or write the table directly: people file through `report`, admins work through `adm_report*`.
create table if not exists public.app_9e1318caf6_content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('live','group','group_message','chat','video')),
  target_id text not null check (char_length(target_id) between 1 and 64),
  target_user uuid references auth.users(id) on delete set null,
  reason text not null check (char_length(reason) between 1 and 200),
  details text check (char_length(details) <= 1000),
  snapshot jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open','done','dismissed')),
  admin_note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null
);
create index if not exists app_9e1318caf6_content_reports_list on public.app_9e1318caf6_content_reports (status, created_at desc);
create index if not exists app_9e1318caf6_content_reports_target_user on public.app_9e1318caf6_content_reports (target_user);
create index if not exists app_9e1318caf6_content_reports_reporter on public.app_9e1318caf6_content_reports (reporter_id, created_at desc);
-- One open report per person and target: a second one updates the first instead of flooding the list.
create unique index if not exists app_9e1318caf6_content_reports_once on public.app_9e1318caf6_content_reports (reporter_id, kind, target_id) where status = 'open';
alter table public.app_9e1318caf6_content_reports enable row level security;
revoke all on public.app_9e1318caf6_content_reports from anon, authenticated;

-- Files one report as `p_from`. Checks that the target exists and that this person can see it, and keeps a copy of what was
-- reported, because the live, the message or the video may be gone when an admin looks.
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
revoke all on function public.app_9e1318caf6_file_report(uuid,text,text,text,text) from public, anon, authenticated;

create or replace function public.app_9e1318caf6_report(p_kind text, p_target text, p_reason text, p_details text default null)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  perform app_9e1318caf6_file_report(auth.uid(), p_kind, p_target, p_reason, p_details);
end $function$;
revoke all on function public.app_9e1318caf6_report(text,text,text,text) from public, anon;
grant execute on function public.app_9e1318caf6_report(text,text,text,text) to authenticated;

-- Older app versions still write video reports into the old table: they reach the same list.
create or replace function public.app_9e1318caf6_old_report_copy() returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  begin perform app_9e1318caf6_file_report(new.user_id, 'video', new.post_id::text, new.reason, null); exception when others then null; end;
  return new;
end $function$;
revoke all on function public.app_9e1318caf6_old_report_copy() from public, anon, authenticated;
drop trigger if exists app_9e1318caf6_old_report_copy on public.app_9e1318caf6_reports;
create trigger app_9e1318caf6_old_report_copy after insert on public.app_9e1318caf6_reports for each row execute function public.app_9e1318caf6_old_report_copy();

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
        else true end) j
    from app_9e1318caf6_content_reports c
      left join app_9e1318caf6_profiles a on a.id=c.reporter_id left join app_9e1318caf6_profiles b on b.id=c.target_user
    where (p_status='all' or c.status=p_status) and (p_kind is null or c.kind=p_kind)
    order by c.created_at desc limit 200) t),'[]'::jsonb);
end $function$;

create or replace function public.app_9e1318caf6_adm_reports_open() returns integer language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  return (select count(*)::int from app_9e1318caf6_content_reports where status='open');
end $function$;

-- Closes a report, and with it the other open reports about the same thing.
create or replace function public.app_9e1318caf6_adm_report_set(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare k text; t text;
begin
  if not app_9e1318caf6_is_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('done','dismissed') then raise exception 'Unknown status'; end if;
  select kind, target_id into k, t from app_9e1318caf6_content_reports where id=p_id;
  if k is null then raise exception 'Report not found'; end if;
  update app_9e1318caf6_content_reports set status=p_status, admin_note=nullif(left(trim(coalesce(p_note,'')),500),''), resolved_at=now(), resolved_by=auth.uid()
    where status='open' and kind=k and target_id=t;
end $function$;

revoke all on function public.app_9e1318caf6_adm_reports(text,text), public.app_9e1318caf6_adm_reports_open(), public.app_9e1318caf6_adm_report_set(uuid,text,text) from public, anon;
grant execute on function public.app_9e1318caf6_adm_reports(text,text), public.app_9e1318caf6_adm_reports_open(), public.app_9e1318caf6_adm_report_set(uuid,text,text) to authenticated;
