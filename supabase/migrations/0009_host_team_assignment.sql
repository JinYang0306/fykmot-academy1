-- Host-controlled student team assignment.
-- Apply after 0008_timer_and_host_hardening.sql.

-- Students are auto-assigned to the least-populated team when they join.
-- The Host can move them while the room is still in the waiting lobby.
create or replace function public.join_room(
  p_room_code text,
  p_display_name text,
  p_team_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.rooms;
  v_team uuid;
  v_player public.room_players;
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in required';
  end if;

  if public.is_host_unlocked() then
    raise exception 'Host account cannot join as a student. Use a separate browser or device.';
  end if;

  if exists (select 1 from public.room_players where id = auth.uid() and is_host = true) then
    raise exception 'Host account cannot join as a student. Use a separate browser or device.';
  end if;

  if char_length(trim(p_display_name)) not between 1 and 24 then
    raise exception 'Nickname must be 1–24 characters';
  end if;

  select * into v_room
  from public.rooms
  where room_code = trim(p_room_code) and status = 'waiting';

  if not found then
    raise exception 'Room not found or game already started';
  end if;

  select count(*) into v_count
  from public.room_players
  where room_id = v_room.id and id <> auth.uid();

  if v_count >= 17 then
    raise exception 'Room is full';
  end if;

  if exists (
    select 1 from public.room_players
    where room_id = v_room.id
      and id <> auth.uid()
      and lower(display_name) = lower(trim(p_display_name))
  ) then
    raise exception 'Nickname already taken';
  end if;

  select t.id into v_team
  from public.room_teams t
  left join public.room_players p
    on p.team_id = t.id and p.room_id = v_room.id and p.id <> auth.uid()
  where t.room_id = v_room.id
  group by t.id, t.name
  having count(p.id) < 4
  order by count(p.id), t.name
  limit 1;

  if v_team is null then
    raise exception 'All teams are full';
  end if;

  insert into public.room_players(id, room_id, team_id, display_name, is_host)
  values (auth.uid(), v_room.id, v_team, trim(p_display_name), false)
  on conflict (id) do update
    set room_id = excluded.room_id,
        team_id = excluded.team_id,
        display_name = excluded.display_name,
        is_host = false,
        joined_at = now()
  returning * into v_player;

  return to_jsonb(v_player);
end;
$$;

revoke all on function public.join_room(text, text, uuid) from public, anon;
grant execute on function public.join_room(text, text, uuid) to authenticated;

create or replace function public.assign_room_player_team(
  p_room_id uuid,
  p_player_id uuid,
  p_team_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room_status text;
  v_player public.room_players;
  v_team_count integer;
begin
  if not public.is_room_host(p_room_id) then
    raise exception 'Host permission required';
  end if;

  select status into v_room_status
  from public.rooms
  where id = p_room_id;

  if v_room_status <> 'waiting' then
    raise exception 'Teams can only be changed before the game starts';
  end if;

  select * into v_player
  from public.room_players
  where room_id = p_room_id and id = p_player_id and is_host = false;

  if not found then
    raise exception 'Student not found in this room';
  end if;

  if not exists (
    select 1 from public.room_teams
    where id = p_team_id and room_id = p_room_id
  ) then
    raise exception 'Selected team does not belong to this room';
  end if;

  select count(*) into v_team_count
  from public.room_players
  where room_id = p_room_id
    and team_id = p_team_id
    and id <> p_player_id;

  if v_team_count >= 4 then
    raise exception 'Selected team is full';
  end if;

  update public.room_players
  set team_id = p_team_id
  where room_id = p_room_id and id = p_player_id
  returning * into v_player;

  return to_jsonb(v_player);
end;
$$;

revoke all on function public.assign_room_player_team(uuid, uuid, uuid) from public, anon;
grant execute on function public.assign_room_player_team(uuid, uuid, uuid) to authenticated;
