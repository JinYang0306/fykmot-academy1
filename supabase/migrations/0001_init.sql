-- FYKMOT 2026 initial schema. Run in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique check (room_code ~ '^[0-9]{6}$'),
  host_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'waiting' check (status in ('waiting','live','ended')),
  game_mode text not null default 'buzzer' check (game_mode in ('buzzer','jeopardy','individual')),
  created_at timestamptz not null default now()
);
create table if not exists public.room_teams (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  name text not null,
  emoji text not null,
  color text not null,
  score integer not null default 0,
  unique(room_id,name)
);
create table if not exists public.room_players (
  id uuid primary key references auth.users(id) on delete cascade,
  room_id uuid not null references public.rooms(id) on delete cascade,
  team_id uuid references public.room_teams(id) on delete set null,
  display_name text not null check (char_length(display_name) between 1 and 24),
  is_host boolean not null default false,
  joined_at timestamptz not null default now(),
  unique(room_id,display_name),
  unique(room_id,id)
);
create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  topic text not null default 'General',
  difficulty text not null default 'Medium' check (difficulty in ('Easy','Medium','Hard')),
  points integer not null default 100,
  time_limit integer not null default 30,
  body text not null,
  options jsonb not null default '[]'::jsonb,
  correct_answer text not null,
  explanation text not null default '',
  media_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.game_sessions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  name text not null,
  mode text not null check (mode in ('buzzer','jeopardy','individual')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create table if not exists public.game_questions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions(id) on delete cascade,
  question_id uuid not null references public.questions(id),
  position integer not null,
  question_snapshot jsonb not null,
  unique(session_id,position)
);
create table if not exists public.game_state (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  session_id uuid references public.game_sessions(id) on delete set null,
  current_question_index integer not null default 0,
  seconds_remaining integer not null default 30,
  answer_revealed boolean not null default false,
  buzz_winner_id uuid references public.room_teams(id) on delete set null,
  updated_at timestamptz not null default now()
);
create table if not exists public.buzz_events (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_id uuid not null references auth.users(id),
  team_id uuid not null references public.room_teams(id),
  created_at timestamptz not null default now()
);
create table if not exists public.score_transactions (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  team_id uuid not null references public.room_teams(id),
  actor_id uuid not null references auth.users(id),
  delta integer not null,
  reason text not null default 'host adjustment',
  created_at timestamptz not null default now()
);

create index if not exists room_players_room_idx on public.room_players(room_id);
create index if not exists game_questions_session_idx on public.game_questions(session_id,position);

create or replace function public.is_room_member(p_room uuid) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.room_players where room_id=p_room and id=auth.uid());
$$;
create or replace function public.is_room_host(p_room uuid) returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.room_players where room_id=p_room and id=auth.uid() and is_host=true);
$$;

create or replace function public.create_room(p_game_mode text default 'buzzer') returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_room public.rooms; v_code text; v_team public.room_teams; v_host_name text;
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 if p_game_mode not in ('buzzer','jeopardy','individual') then raise exception 'Invalid game mode'; end if;
 loop v_code:=lpad((floor(random()*1000000))::int::text,6,'0'); exit when not exists(select 1 from public.rooms where room_code=v_code); end loop;
 insert into public.rooms(room_code,host_id,game_mode) values(v_code,auth.uid(),p_game_mode) returning * into v_room;
 insert into public.room_teams(room_id,name,emoji,color) values
 (v_room.id,'Alpha','🔵','#478bd5'),(v_room.id,'Beta','🟡','#d4a52d'),(v_room.id,'Gamma','🟢','#269b70'),(v_room.id,'Delta','🟣','#a477d8');
 insert into public.room_players(id,room_id,display_name,is_host) values(auth.uid(),v_room.id,'Host',true);
 insert into public.game_state(room_id) values(v_room.id);
 return to_jsonb(v_room);
end $$;

create or replace function public.join_room(p_room_code text,p_display_name text,p_team_id uuid default null) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_room public.rooms; v_team uuid; v_player public.room_players; v_count int;
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 if char_length(trim(p_display_name)) not between 1 and 24 then raise exception 'Nickname must be 1–24 characters'; end if;
 select * into v_room from public.rooms where room_code=p_room_code and status='waiting';
 if not found then raise exception 'Room not found or game already started'; end if;
 select count(*) into v_count from public.room_players where room_id=v_room.id;
 if v_count>=17 then raise exception 'Room is full'; end if;
 if exists(select 1 from public.room_players where room_id=v_room.id and lower(display_name)=lower(trim(p_display_name))) then raise exception 'Nickname already taken'; end if;
 if p_team_id is not null then
   if not exists(select 1 from public.room_teams where id=p_team_id and room_id=v_room.id) then raise exception 'Invalid team'; end if;
   select p_team_id into v_team;
 else
   select t.id into v_team from public.room_teams t left join public.room_players p on p.team_id=t.id where t.room_id=v_room.id group by t.id order by count(p.id),t.name limit 1;
 end if;
 if (select count(*) from public.room_players where team_id=v_team)>=4 then raise exception 'Selected team is full'; end if;
 insert into public.room_players(id,room_id,team_id,display_name,is_host) values(auth.uid(),v_room.id,v_team,trim(p_display_name),false)
 on conflict(id) do update set room_id=excluded.room_id,team_id=excluded.team_id,display_name=excluded.display_name,is_host=false returning * into v_player;
 return to_jsonb(v_player);
end $$;

create or replace function public.host_game_action(p_room_id uuid,p_action text,p_payload jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_state public.game_state;
begin
 if not public.is_room_host(p_room_id) then raise exception 'Host permission required'; end if;
 if p_action='start' then
   update public.rooms set status='live' where id=p_room_id;
   update public.game_state set current_question_index=0,answer_revealed=false,buzz_winner_id=null,updated_at=now() where room_id=p_room_id returning * into v_state;
 elsif p_action='next' then
   update public.game_state set current_question_index=current_question_index+1,answer_revealed=false,buzz_winner_id=null,updated_at=now() where room_id=p_room_id returning * into v_state;
 elsif p_action='reveal' then
   update public.game_state set answer_revealed=true,updated_at=now() where room_id=p_room_id returning * into v_state;
 elsif p_action='reset_buzzer' then
   update public.game_state set buzz_winner_id=null,updated_at=now() where room_id=p_room_id returning * into v_state;
 elsif p_action='end' then
   update public.rooms set status='ended' where id=p_room_id;
   update public.game_state set updated_at=now() where room_id=p_room_id returning * into v_state;
 else raise exception 'Unknown host action'; end if;
 return to_jsonb(v_state);
end $$;

create or replace function public.submit_buzz(p_room_id uuid) returns uuid
language plpgsql security definer set search_path=public as $$
declare v_team uuid; v_winner uuid;
begin
 select team_id into v_team from public.room_players where room_id=p_room_id and id=auth.uid() and is_host=false;
 if v_team is null then raise exception 'Join a team before buzzing'; end if;
 if not exists(select 1 from public.rooms where id=p_room_id and status='live') then raise exception 'Game is not live'; end if;
 update public.game_state set buzz_winner_id=v_team,updated_at=now() where room_id=p_room_id and buzz_winner_id is null returning buzz_winner_id into v_winner;
 if v_winner is null then raise exception 'Buzzer already claimed'; end if;
 insert into public.buzz_events(room_id,player_id,team_id) values(p_room_id,auth.uid(),v_team);
 return v_winner;
end $$;

create or replace function public.adjust_team_score(p_room_id uuid,p_team_id uuid,p_delta integer) returns integer
language plpgsql security definer set search_path=public as $$
declare v_score integer;
begin
 if not public.is_room_host(p_room_id) then raise exception 'Host permission required'; end if;
 if abs(p_delta)>10000 then raise exception 'Score adjustment too large'; end if;
 update public.room_teams set score=score+p_delta where id=p_team_id and room_id=p_room_id returning score into v_score;
 if v_score is null then raise exception 'Team not found'; end if;
 insert into public.score_transactions(room_id,team_id,actor_id,delta) values(p_room_id,p_team_id,auth.uid(),p_delta);
 return v_score;
end $$;

alter table public.rooms enable row level security;
alter table public.room_teams enable row level security;
alter table public.room_players enable row level security;
alter table public.questions enable row level security;
alter table public.game_sessions enable row level security;
alter table public.game_questions enable row level security;
alter table public.game_state enable row level security;
alter table public.buzz_events enable row level security;
alter table public.score_transactions enable row level security;

create policy "room members can view their room" on public.rooms for select using(public.is_room_member(id));
create policy "room members can view teams" on public.room_teams for select using(public.is_room_member(room_id));
create policy "room members can view participants" on public.room_players for select using(public.is_room_member(room_id));
create policy "users manage own questions" on public.questions for all using(owner_id=auth.uid()) with check(owner_id=auth.uid());
create policy "room members view sessions" on public.game_sessions for select using(public.is_room_member(room_id));
create policy "room members view game question snapshots" on public.game_questions for select using(exists(select 1 from public.game_sessions s where s.id=session_id and public.is_room_member(s.room_id)));
create policy "room members view game state" on public.game_state for select using(public.is_room_member(room_id));
create policy "room members view buzz events" on public.buzz_events for select using(public.is_room_member(room_id));
create policy "room members view score transactions" on public.score_transactions for select using(public.is_room_member(room_id));

grant execute on function public.create_room(text) to authenticated;
grant execute on function public.join_room(text,text,uuid) to authenticated;
grant execute on function public.host_game_action(uuid,text,jsonb) to authenticated;
grant execute on function public.submit_buzz(uuid) to authenticated;
grant execute on function public.adjust_team_score(uuid,uuid,integer) to authenticated;
grant execute on function public.is_room_member(uuid) to authenticated;
grant execute on function public.is_room_host(uuid) to authenticated;

-- Realtime publication for synchronized lobby and game-state updates.
do $$ begin
 alter publication supabase_realtime add table public.room_players;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin
 alter publication supabase_realtime add table public.room_teams;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin
 alter publication supabase_realtime add table public.game_state;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- Public bucket for question diagrams/images/GIFs (8 MB application limit).
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('question-media','question-media',true,8388608,array['image/png','image/jpeg','image/webp','image/gif','image/svg+xml'])
on conflict(id) do nothing;
create policy "authenticated users upload question media" on storage.objects for insert to authenticated with check(bucket_id='question-media');
create policy "public can read question media" on storage.objects for select using(bucket_id='question-media');
