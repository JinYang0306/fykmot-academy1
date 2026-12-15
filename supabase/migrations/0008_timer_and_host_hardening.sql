-- FYKMOT hardening: preserve Host password checks and synchronize live timers.
-- Apply after 0007_create_room_membership_upsert.sql.

-- Keep the room-membership upsert from 0007, but restore the Host password gate
-- that was present in 0005 and accidentally omitted by 0007.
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

  if not public.is_host_unlocked() then
    raise exception 'Host password required';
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

-- Shared timer state. Clients derive the countdown from timer_ends_at,
-- rather than each browser maintaining its own independent clock.
alter table public.game_state
  add column if not exists timer_running boolean not null default false,
  add column if not exists timer_ends_at timestamptz;

create or replace function public.set_room_timer(
  p_room_id uuid,
  p_action text,
  p_seconds integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.game_state;
  v_seconds integer;
begin
  if not public.is_room_host(p_room_id) then
    raise exception 'Host permission required';
  end if;

  if p_action = 'start' then
    select case
      when p_seconds is not null then p_seconds
      else seconds_remaining
    end
    into v_seconds
    from public.game_state
    where room_id = p_room_id;

    if v_seconds is null or v_seconds < 1 or v_seconds > 3600 then
      raise exception 'Timer must be between 1 and 3600 seconds';
    end if;

    update public.game_state
    set seconds_remaining = v_seconds,
        timer_running = true,
        timer_ends_at = now() + make_interval(secs => v_seconds),
        updated_at = now()
    where room_id = p_room_id
    returning * into v_state;

  elsif p_action = 'pause' then
    update public.game_state
    set seconds_remaining = case
          when timer_running and timer_ends_at is not null
            then greatest(0, ceil(extract(epoch from (timer_ends_at - now())))::integer)
          else seconds_remaining
        end,
        timer_running = false,
        timer_ends_at = null,
        updated_at = now()
    where room_id = p_room_id
    returning * into v_state;

  elsif p_action = 'reset' then
    if p_seconds is null or p_seconds < 1 or p_seconds > 3600 then
      raise exception 'Timer must be between 1 and 3600 seconds';
    end if;

    update public.game_state
    set seconds_remaining = p_seconds,
        timer_running = false,
        timer_ends_at = null,
        updated_at = now()
    where room_id = p_room_id
    returning * into v_state;

  else
    raise exception 'Unknown timer action';
  end if;

  if v_state.room_id is null then
    raise exception 'Game state not found';
  end if;

  return to_jsonb(v_state);
end;
$$;

revoke all on function public.set_room_timer(uuid, text, integer) from public, anon;
grant execute on function public.set_room_timer(uuid, text, integer) to authenticated;

-- Prevent unbounded or negative manual score awards through the grading RPC.
create or replace function public.grade_quiz_answer(
  p_attempt_id uuid,
  p_is_correct boolean,
  p_points integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt public.question_attempts;
  v_room_mode text;
  v_new_points integer;
  v_delta integer;
begin
  select * into v_attempt
  from public.question_attempts
  where id = p_attempt_id;

  if not found then
    raise exception 'Answer submission not found';
  end if;

  if not public.is_room_host(v_attempt.room_id) then
    raise exception 'Host permission required';
  end if;

  if p_is_correct and coalesce(p_points, 100) not between 0 and 10000 then
    raise exception 'Points must be between 0 and 10000';
  end if;

  select game_mode into v_room_mode
  from public.rooms
  where id = v_attempt.room_id;

  v_new_points := case when p_is_correct then coalesce(p_points, 100) else 0 end;
  v_delta := v_new_points - v_attempt.points_awarded;

  update public.question_attempts
  set is_correct = p_is_correct,
      points_awarded = v_new_points,
      graded_by = auth.uid(),
      graded_at = now()
  where id = p_attempt_id
  returning * into v_attempt;

  if v_room_mode <> 'individual' and v_attempt.team_id is not null and v_delta <> 0 then
    update public.room_teams
    set score = score + v_delta
    where id = v_attempt.team_id and room_id = v_attempt.room_id;
  end if;

  return jsonb_build_object(
    'attempt_id', v_attempt.id,
    'is_correct', v_attempt.is_correct,
    'points_awarded', v_attempt.points_awarded
  );
end;
$$;

grant execute on function public.grade_quiz_answer(uuid, boolean, integer) to authenticated;

-- Keep live quiz question snapshots and attempts accessible only through
-- the intended SECURITY DEFINER RPCs and the explicit attempts SELECT policy.
revoke all on public.room_quiz_questions from public, anon, authenticated;
revoke all on public.question_attempts from public, anon, authenticated;
grant select on public.question_attempts to authenticated;

-- The legacy game_questions snapshot table has a broad room-member SELECT
-- policy and may contain correct answers. The current app uses
-- room_quiz_questions + get_room_quiz_question instead, so close the legacy path.
drop policy if exists "room members view game question snapshots" on public.game_questions;
revoke all on public.game_questions from anon, authenticated;
revoke all on public.game_sessions from anon, authenticated;

-- Only a password-unlocked Host session may upload question media.
drop policy if exists "authenticated users upload question media" on storage.objects;
create policy "host sessions upload question media"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'question-media'
  and public.is_host_unlocked()
);


-- Students may request only the active question. A reveal unlocks only that
-- active question, never future or past question snapshots.
create or replace function public.get_room_quiz_question(
  p_room_id uuid,
  p_question_index integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_data jsonb;
  v_current_index integer;
  v_revealed boolean;
  v_is_host boolean;
begin
  if not public.is_room_member(p_room_id) then
    raise exception 'Join this room first';
  end if;

  select current_question_index, answer_revealed
    into v_current_index, v_revealed
  from public.game_state
  where room_id = p_room_id;

  if v_current_index is null then
    raise exception 'Game state not found';
  end if;

  v_is_host := public.is_room_host(p_room_id);

  if not v_is_host and p_question_index <> v_current_index then
    raise exception 'Only the active question is available';
  end if;

  select question_data into v_data
  from public.room_quiz_questions
  where room_id = p_room_id and position = p_question_index;

  if v_data is null then
    return null;
  end if;

  if v_is_host or (v_revealed and p_question_index = v_current_index) then
    return v_data;
  end if;

  return v_data - 'correct_answer' - 'explanation';
end;
$$;
revoke all on function public.get_room_quiz_question(uuid, integer) from public, anon;
grant execute on function public.get_room_quiz_question(uuid, integer) to authenticated;

-- Keep all live-game mutations and answer reads on authenticated sessions.
revoke all on function public.create_room(text, uuid) from public, anon;
grant execute on function public.create_room(text, uuid) to authenticated;
revoke all on function public.host_game_action(uuid, text, jsonb) from public, anon;
grant execute on function public.host_game_action(uuid, text, jsonb) to authenticated;
revoke all on function public.submit_buzz(uuid) from public, anon;
grant execute on function public.submit_buzz(uuid) to authenticated;
revoke all on function public.adjust_team_score(uuid, uuid, integer) from public, anon;
grant execute on function public.adjust_team_score(uuid, uuid, integer) to authenticated;
revoke all on function public.publish_room_quiz(uuid, jsonb) from public, anon;
grant execute on function public.publish_room_quiz(uuid, jsonb) to authenticated;
revoke all on function public.submit_quiz_answer(uuid, integer, text) from public, anon;
grant execute on function public.submit_quiz_answer(uuid, integer, text) to authenticated;
revoke all on function public.grade_quiz_answer(uuid, boolean, integer) from public, anon;
grant execute on function public.grade_quiz_answer(uuid, boolean, integer) to authenticated;
revoke all on function public.get_room_quiz_attempts(uuid, integer) from public, anon;
grant execute on function public.get_room_quiz_attempts(uuid, integer) to authenticated;
revoke all on function public.get_room_quiz_leaderboard(uuid) from public, anon;
grant execute on function public.get_room_quiz_leaderboard(uuid) to authenticated;

-- Keep question index and its default timer valid on every Host transition.
create or replace function public.host_game_action(
  p_room_id uuid,
  p_action text,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.game_state;
  v_next_index integer;
  v_seconds integer;
begin
  if not public.is_room_host(p_room_id) then
    raise exception 'Host permission required';
  end if;

  if p_action = 'start' then
    if not exists (
      select 1 from public.room_quiz_questions
      where room_id = p_room_id and position = 0
    ) then
      raise exception 'Publish at least one question before starting';
    end if;

    select greatest(1, least(3600, coalesce((question_data->>'time_limit')::integer, 30)))
      into v_seconds
    from public.room_quiz_questions
    where room_id = p_room_id and position = 0;

    update public.rooms set status = 'live' where id = p_room_id;
    update public.game_state
    set current_question_index = 0,
        seconds_remaining = v_seconds,
        timer_running = false,
        timer_ends_at = null,
        answer_revealed = false,
        buzz_winner_id = null,
        updated_at = now()
    where room_id = p_room_id
    returning * into v_state;

  elsif p_action = 'next' then
    select current_question_index + 1
      into v_next_index
    from public.game_state
    where room_id = p_room_id;

    select greatest(1, least(3600, coalesce((question_data->>'time_limit')::integer, 30)))
      into v_seconds
    from public.room_quiz_questions
    where room_id = p_room_id and position = v_next_index;

    if v_seconds is null then
      raise exception 'There are no more questions in this session';
    end if;

    update public.game_state
    set current_question_index = v_next_index,
        seconds_remaining = v_seconds,
        timer_running = false,
        timer_ends_at = null,
        answer_revealed = false,
        buzz_winner_id = null,
        updated_at = now()
    where room_id = p_room_id
    returning * into v_state;

  elsif p_action = 'reveal' then
    update public.game_state
    set answer_revealed = true, updated_at = now()
    where room_id = p_room_id
    returning * into v_state;

  elsif p_action = 'reset_buzzer' then
    update public.game_state
    set buzz_winner_id = null, updated_at = now()
    where room_id = p_room_id
    returning * into v_state;

  elsif p_action = 'end' then
    update public.rooms set status = 'ended' where id = p_room_id;
    update public.game_state
    set timer_running = false,
        timer_ends_at = null,
        updated_at = now()
    where room_id = p_room_id
    returning * into v_state;

  else
    raise exception 'Unknown host action';
  end if;

  return to_jsonb(v_state);
end;
$$;

grant execute on function public.host_game_action(uuid, text, jsonb) to authenticated;
