-- Shared Host password protection.
-- Apply after 0001_init.sql and 0002_long_term_platform.sql.
-- Configure HOST_ACCESS_PASSWORD as a Supabase Edge Function secret (never in frontend code).

create table if not exists public.host_access_sessions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create table if not exists public.host_access_attempts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.host_access_sessions enable row level security;
alter table public.host_access_attempts enable row level security;
revoke all on public.host_access_sessions, public.host_access_attempts from anon, authenticated;

create or replace function public.is_host_unlocked()
returns boolean
language sql stable security definer set search_path=public as $$
  select exists(
    select 1 from public.host_access_sessions
    where user_id=auth.uid() and expires_at > now()
  );
$$;
revoke all on function public.is_host_unlocked() from public, anon;
grant execute on function public.is_host_unlocked() to authenticated;

-- A room's host flag alone is no longer sufficient: the current user must
-- also have a valid password-authorized session.
create or replace function public.is_room_host(p_room uuid)
returns boolean
language sql stable security definer set search_path=public as $$
  select public.is_host_unlocked() and exists(
    select 1 from public.room_players
    where room_id=p_room and id=auth.uid() and is_host=true
  );
$$;
revoke all on function public.is_room_host(uuid) from public, anon;
grant execute on function public.is_room_host(uuid) to authenticated;

-- Replace the room creator from 0002 so it refuses creation without password access.
create or replace function public.create_room(p_game_mode text default 'buzzer', p_camp_id uuid default null)
returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_room public.rooms; v_code text;
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 if not public.is_host_unlocked() then raise exception 'Host password required'; end if;
 if p_game_mode not in ('buzzer','jeopardy','individual') then raise exception 'Invalid game mode'; end if;
 if p_camp_id is not null and not (public.is_platform_admin() or exists(select 1 from public.camps where id=p_camp_id and status='published')) then
   raise exception 'Camp not found or not available';
 end if;
 loop
   v_code:=lpad((floor(random()*1000000))::int::text,6,'0');
   exit when not exists(select 1 from public.rooms where room_code=v_code);
 end loop;
 insert into public.rooms(room_code,host_id,game_mode,camp_id)
 values(v_code,auth.uid(),p_game_mode,p_camp_id) returning * into v_room;
 insert into public.room_teams(room_id,name,emoji,color) values
 (v_room.id,'Alpha','🔵','#478bd5'),(v_room.id,'Beta','🟡','#d4a52d'),(v_room.id,'Gamma','🟢','#269b70'),(v_room.id,'Delta','🟣','#a477d8');
 insert into public.room_players(id,room_id,display_name,is_host) values(auth.uid(),v_room.id,'Host',true);
 insert into public.game_state(room_id) values(v_room.id);
 return to_jsonb(v_room);
end $$;
grant execute on function public.create_room(text,uuid) to authenticated;
