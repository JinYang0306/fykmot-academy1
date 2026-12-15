-- 0010: durable quiz sessions, individual statistics, reconnect recovery and RLS tightening.
-- Apply after 0009_host_team_assignment.sql.

-- Keep Individual Quiz attempts private: students may see their own attempts,
-- while Team Quiz students may also see attempts from their own team.
drop policy if exists "host and submitter view quiz attempts" on public.question_attempts;
create policy "host and permitted participants view quiz attempts"
on public.question_attempts
for select
using (
  public.is_room_host(room_id)
  or player_id = auth.uid()
  or exists (
    select 1
    from public.room_players me
    join public.rooms r on r.id = me.room_id
    where me.room_id = question_attempts.room_id
      and me.id = auth.uid()
      and me.team_id = question_attempts.team_id
      and r.game_mode <> 'individual'
  )
);

-- Publish a durable session record and immutable question snapshots.
drop function if exists public.publish_room_quiz(uuid, jsonb);
create or replace function public.publish_room_quiz(
  p_room_id uuid,
  p_questions jsonb,
  p_session_name text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_session_id uuid;
  v_room public.rooms;
begin
  if not public.is_room_host(p_room_id) then
    raise exception 'Host permission required';
  end if;

  select * into v_room
  from public.rooms
  where id = p_room_id
  for update;

  if not found then
    raise exception 'Room not found';
  end if;

  if v_room.status <> 'waiting' then
    raise exception 'A session can only be published before the game starts';
  end if;

  if jsonb_typeof(p_questions) <> 'array'
     or jsonb_array_length(p_questions) = 0 then
    raise exception 'Select at least one question';
  end if;

  if exists (
    select 1 from public.question_attempts
    where room_id = p_room_id
  ) then
    raise exception 'Cannot replace a session after answers have been submitted';
  end if;

  insert into public.game_sessions(room_id, name, mode, created_by, camp_id)
  values (
    p_room_id,
    coalesce(nullif(trim(p_session_name), ''), 'Math Challenge'),
    v_room.game_mode,
    auth.uid(),
    v_room.camp_id
  )
  returning id into v_session_id;

  delete from public.room_quiz_questions where room_id = p_room_id;

  insert into public.room_quiz_questions(room_id, position, question_data)
  select p_room_id, (item.ordinality - 1)::integer, item.value
  from jsonb_array_elements(p_questions) with ordinality as item(value, ordinality);

  get diagnostics v_count = row_count;

  -- Link snapshots to source questions when the supplied ID is a valid UUID
  -- and still belongs to the question bank. The JSON snapshot remains the
  -- authoritative copy for this session if the source question is later edited.
  insert into public.game_questions(session_id, question_id, position, question_snapshot)
  select
    v_session_id,
    q.id,
    (item.ordinality - 1)::integer,
    item.value
  from jsonb_array_elements(p_questions) with ordinality as item(value, ordinality)
  join public.questions q
    on q.id = case
      when coalesce(item.value->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}

  update public.game_state
  set session_id = v_session_id,
      current_question_index = 0,
      answer_revealed = false,
      buzz_winner_id = null,
      timer_running = false,
      timer_ends_at = null,
      updated_at = now()
  where room_id = p_room_id;

  return v_count;
end;
$$;

revoke all on function public.publish_room_quiz(uuid, jsonb, text) from public, anon;
grant execute on function public.publish_room_quiz(uuid, jsonb, text) to authenticated;

-- Safe manifest for all room members: no question body or answer is returned.
create or replace function public.get_room_quiz_manifest(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not public.is_room_member(p_room_id) then
    raise exception 'Join this room first';
  end if;

  select jsonb_build_object(
    'session_id', gs.session_id,
    'session_name', coalesce(s.name, 'Math Challenge'),
    'game_mode', r.game_mode,
    'question_count', (
      select count(*)::integer
      from public.room_quiz_questions q
      where q.room_id = p_room_id
    )
  )
  into v_result
  from public.game_state gs
  join public.rooms r on r.id = gs.room_id
  left join public.game_sessions s on s.id = gs.session_id
  where gs.room_id = p_room_id;

  return coalesce(v_result, '{}'::jsonb);
end;
$$;

revoke all on function public.get_room_quiz_manifest(uuid) from public, anon;
grant execute on function public.get_room_quiz_manifest(uuid) to authenticated;

-- Individual standings now include attempts, accuracy and the current
-- consecutive-correct streak (counting backwards from the latest attempt).
create or replace function public.get_room_quiz_leaderboard(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_result jsonb;
begin
  if not public.is_room_member(p_room_id) then
    raise exception 'Join this room first';
  end if;

  select game_mode into v_mode
  from public.rooms
  where id = p_room_id;

  if v_mode = 'individual' then
    with people as (
      select p.id as player_id, p.display_name
      from public.room_players p
      where p.room_id = p_room_id and p.is_host = false
    ),
    totals as (
      select
        a.player_id,
        coalesce(sum(a.points_awarded), 0)::integer as score,
        count(*)::integer as attempted,
        count(*) filter (where a.is_correct is true)::integer as correct
      from public.question_attempts a
      where a.room_id = p_room_id
      group by a.player_id
    ),
    ranked as (
      select
        a.player_id,
        a.is_correct,
        row_number() over (
          partition by a.player_id
          order by a.submitted_at desc, a.id desc
        ) as rn
      from public.question_attempts a
      where a.room_id = p_room_id
    ),
    streaks as (
      select r.player_id, count(*)::integer as streak
      from ranked r
      where r.is_correct is true
        and r.rn < coalesce((
          select min(r2.rn)
          from ranked r2
          where r2.player_id = r.player_id
            and r2.is_correct is distinct from true
        ), 2147483647)
      group by r.player_id
    )
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'player_id', p.player_id,
        'display_name', p.display_name,
        'score', coalesce(t.score, 0),
        'attempted', coalesce(t.attempted, 0),
        'correct', coalesce(t.correct, 0),
        'accuracy_percent', case
          when coalesce(t.attempted, 0) = 0 then 0
          else round(100.0 * t.correct / t.attempted, 1)
        end,
        'streak', coalesce(s.streak, 0)
      )
      order by coalesce(t.score, 0) desc, p.display_name
    ), '[]'::jsonb)
    into v_result
    from people p
    left join totals t on t.player_id = p.player_id
    left join streaks s on s.player_id = p.player_id;
  else
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'team_id', t.id,
          'name', t.name,
          'emoji', t.emoji,
          'score', t.score
        )
        order by t.score desc, t.name
      ),
      '[]'::jsonb
    )
    into v_result
    from public.room_teams t
    where t.room_id = p_room_id;
  end if;

  return coalesce(v_result, '[]'::jsonb);
end;
$$;

revoke all on function public.get_room_quiz_leaderboard(uuid) from public, anon;
grant execute on function public.get_room_quiz_leaderboard(uuid) to authenticated;

-- Realtime delivery is required for reconnect-safe submission and standings refresh.
do $$
begin
  alter publication supabase_realtime add table public.question_attempts;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;

      then (item.value->>'id')::uuid
      else null
    end;

  update public.game_state
  set session_id = v_session_id,
      current_question_index = 0,
      answer_revealed = false,
      buzz_winner_id = null,
      timer_running = false,
      timer_ends_at = null,
      updated_at = now()
  where room_id = p_room_id;

  return v_count;
end;
$$;

revoke all on function public.publish_room_quiz(uuid, jsonb, text) from public, anon;
grant execute on function public.publish_room_quiz(uuid, jsonb, text) to authenticated;

-- Safe manifest for all room members: no question body or answer is returned.
create or replace function public.get_room_quiz_manifest(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not public.is_room_member(p_room_id) then
    raise exception 'Join this room first';
  end if;

  select jsonb_build_object(
    'session_id', gs.session_id,
    'session_name', coalesce(s.name, 'Math Challenge'),
    'game_mode', r.game_mode,
    'question_count', (
      select count(*)::integer
      from public.room_quiz_questions q
      where q.room_id = p_room_id
    )
  )
  into v_result
  from public.game_state gs
  join public.rooms r on r.id = gs.room_id
  left join public.game_sessions s on s.id = gs.session_id
  where gs.room_id = p_room_id;

  return coalesce(v_result, '{}'::jsonb);
end;
$$;

revoke all on function public.get_room_quiz_manifest(uuid) from public, anon;
grant execute on function public.get_room_quiz_manifest(uuid) to authenticated;

-- Individual standings now include attempts, accuracy and the current
-- consecutive-correct streak (counting backwards from the latest attempt).
create or replace function public.get_room_quiz_leaderboard(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_result jsonb;
begin
  if not public.is_room_member(p_room_id) then
    raise exception 'Join this room first';
  end if;

  select game_mode into v_mode
  from public.rooms
  where id = p_room_id;

  if v_mode = 'individual' then
    with people as (
      select p.id as player_id, p.display_name
      from public.room_players p
      where p.room_id = p_room_id and p.is_host = false
    ),
    totals as (
      select
        a.player_id,
        coalesce(sum(a.points_awarded), 0)::integer as score,
        count(*)::integer as attempted,
        count(*) filter (where a.is_correct is true)::integer as correct
      from public.question_attempts a
      where a.room_id = p_room_id
      group by a.player_id
    ),
    ranked as (
      select
        a.player_id,
        a.is_correct,
        row_number() over (
          partition by a.player_id
          order by a.submitted_at desc, a.id desc
        ) as rn
      from public.question_attempts a
      where a.room_id = p_room_id
    ),
    streaks as (
      select r.player_id, count(*)::integer as streak
      from ranked r
      where r.is_correct is true
        and r.rn < coalesce((
          select min(r2.rn)
          from ranked r2
          where r2.player_id = r.player_id
            and r2.is_correct is distinct from true
        ), 2147483647)
      group by r.player_id
    )
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'player_id', p.player_id,
        'display_name', p.display_name,
        'score', coalesce(t.score, 0),
        'attempted', coalesce(t.attempted, 0),
        'correct', coalesce(t.correct, 0),
        'accuracy_percent', case
          when coalesce(t.attempted, 0) = 0 then 0
          else round(100.0 * t.correct / t.attempted, 1)
        end,
        'streak', coalesce(s.streak, 0)
      )
      order by coalesce(t.score, 0) desc, p.display_name
    ), '[]'::jsonb)
    into v_result
    from people p
    left join totals t on t.player_id = p.player_id
    left join streaks s on s.player_id = p.player_id;
  else
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'team_id', t.id,
          'name', t.name,
          'emoji', t.emoji,
          'score', t.score
        )
        order by t.score desc, t.name
      ),
      '[]'::jsonb
    )
    into v_result
    from public.room_teams t
    where t.room_id = p_room_id;
  end if;

  return coalesce(v_result, '[]'::jsonb);
end;
$$;

revoke all on function public.get_room_quiz_leaderboard(uuid) from public, anon;
grant execute on function public.get_room_quiz_leaderboard(uuid) to authenticated;

-- Realtime delivery is required for reconnect-safe submission and standings refresh.
do $$
begin
  alter publication supabase_realtime add table public.question_attempts;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;
