-- Allow the same authenticated user to create a new room.
-- room_players.id is globally unique (one current room membership per user),
-- so move the user's existing membership to the newly created room.
create or replace function public.create_room(
  p_game_mode text default 'buzzer',
  p_camp_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.rooms;
  v_code text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required';
  end if;

  if p_game_mode not in ('buzzer', 'jeopardy', 'individual') then
    raise exception 'Invalid game mode';
  end if;

  if p_camp_id is not null
    and not (
      public.is_platform_admin()
      or exists (
        select 1 from public.camps
        where id = p_camp_id and status = 'published'
      )
    )
  then
    raise exception 'Camp not found or not available';
  end if;

  loop
    v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (
      select 1 from public.rooms where room_code = v_code
    );
  end loop;

  insert into public.rooms(room_code, host_id, game_mode, camp_id)
  values (v_code, auth.uid(), p_game_mode, p_camp_id)
  returning * into v_room;

  insert into public.room_teams(room_id, name, emoji, color)
  values
    (v_room.id, 'Alpha', '🔵', '#478bd5'),
    (v_room.id, 'Beta', '🟡', '#d4a52d'),
    (v_room.id, 'Gamma', '🟢', '#269b70'),
    (v_room.id, 'Delta', '🟣', '#a477d8');

  insert into public.room_players(id, room_id, display_name, is_host, team_id)
  values (auth.uid(), v_room.id, 'Host', true, null)
  on conflict (id) do update
    set room_id = excluded.room_id,
        team_id = null,
        display_name = excluded.display_name,
        is_host = true,
        joined_at = now();

  insert into public.game_state(room_id) values (v_room.id);

  return to_jsonb(v_room);
end;
$$;

grant execute on function public.create_room(text, uuid) to authenticated;
