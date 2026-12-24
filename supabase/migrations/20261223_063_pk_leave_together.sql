-- PK: when one side finishes (or his live ends), both sides and all viewers go back to their own live at once.
-- Before this, "Finish" only closed the battle on the phone that pressed it.
alter table public.app_9e1318caf6_game_sessions add column if not exists closed_at timestamptz;

create or replace function public.app_9e1318caf6_pk_close(p_session uuid, p_user uuid) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare s app_9e1318caf6_game_sessions;
begin
  select * into s from app_9e1318caf6_game_sessions where id = p_session and game = 'pk' for update;
  if not found or p_user is null or p_user not in (s.host_id, s.opponent_id) then raise exception 'Game not found'; end if;
  if s.status = 'active' then -- leaving in the middle: the other side wins (a PK has no stake, so no coins move)
    perform app_9e1318caf6_game_payout(s.id, case when p_user = s.host_id then s.opponent_id else s.host_id end, 'forfeit');
  elsif s.status <> 'finished' then return;
  end if;
  update app_9e1318caf6_game_sessions set closed_at = now(), updated_at = now() where id = s.id and closed_at is null;
end $function$;

create or replace function public.app_9e1318caf6_pk_leave(p_session uuid) returns void
language plpgsql security definer set search_path to 'public' as $function$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  perform app_9e1318caf6_pk_close(p_session, auth.uid());
end $function$;

-- A live that ends for any reason (closed app, lost phone, ended by the server) also releases the other side.
create or replace function public.app_9e1318caf6_pk_live_ended() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare x uuid;
begin
  for x in select id from app_9e1318caf6_game_sessions
            where game = 'pk' and closed_at is null and (host_room = new.id::text or opp_room = new.id::text)
              and (status = 'active' or (status = 'finished' and finished_at > now() - interval '5 minutes')) loop
    begin
      perform app_9e1318caf6_pk_close(x, new.host_id);
    exception when others then raise warning 'pk_live_ended: %', sqlerrm; -- ending a live must never fail because of a PK
    end;
  end loop;
  return new;
end $function$;
drop trigger if exists app_9e1318caf6_pk_live_ended on public.app_9e1318caf6_live_rooms;
create trigger app_9e1318caf6_pk_live_ended after update of is_live on public.app_9e1318caf6_live_rooms
  for each row when (old.is_live and not new.is_live) execute function public.app_9e1318caf6_pk_live_ended();

revoke all on function public.app_9e1318caf6_pk_close(uuid,uuid), public.app_9e1318caf6_pk_live_ended() from public, anon, authenticated;
revoke all on function public.app_9e1318caf6_pk_leave(uuid) from public, anon;
grant execute on function public.app_9e1318caf6_pk_leave(uuid) to authenticated;
notify pgrst, 'reload schema';
