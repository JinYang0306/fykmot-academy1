-- Allow the room Host to rename a team at any time.
create or replace function public.rename_room_team(
  p_room_id uuid,
  p_team_id uuid,
  p_name text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_room_host(p_room_id) then
    raise exception 'Host access required';
  end if;

  if p_name is null or length(btrim(p_name)) = 0 then
    raise exception 'Team name cannot be empty';
  end if;

  if length(btrim(p_name)) > 30 then
    raise exception 'Team name must be 30 characters or fewer';
  end if;

  update public.room_teams
  set name = btrim(p_name)
  where id = p_team_id and room_id = p_room_id;

  if not found then
    raise exception 'Team not found in this room';
  end if;
end;
$$;

revoke all on function public.rename_room_team(uuid, uuid, text) from public, anon;
grant execute on function public.rename_room_team(uuid, uuid, text) to authenticated;
