-- FYKMOT live quiz submissions: simultaneous team / individual answers.
-- Apply after 0001_init.sql and 0002_long_term_platform.sql.
create table if not exists public.room_quiz_questions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  position integer not null,
  question_data jsonb not null,
  created_at timestamptz not null default now(),
  unique(room_id, position)
);

create table if not exists public.question_attempts (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  question_index integer not null,
  player_id uuid not null references auth.users(id) on delete cascade,
  team_id uuid references public.room_teams(id) on delete cascade,
  answer text not null,
  is_correct boolean,
  points_awarded integer not null default 0,
  graded_by uuid references auth.users(id),
  submitted_at timestamptz not null default now(),
  graded_at timestamptz
);

-- Team-mode one-attempt-per-team is enforced under an advisory transaction lock in the RPC.
create unique index if not exists quiz_player_one_attempt
  on public.question_attempts(room_id, question_index, player_id);
create index if not exists quiz_attempts_room_question
  on public.question_attempts(room_id, question_index, submitted_at);

alter table public.room_quiz_questions enable row level security;
alter table public.question_attempts enable row level security;

revoke all on public.room_quiz_questions from anon, authenticated;
drop policy if exists "host and submitter view quiz attempts" on public.question_attempts;
create policy "host and submitter view quiz attempts" on public.question_attempts
for select using (
  public.is_room_host(room_id)
  or player_id = auth.uid()
  or exists (
    select 1 from public.room_players me
    where me.room_id = question_attempts.room_id
      and me.id = auth.uid()
      and me.team_id = question_attempts.team_id
  )
);

grant select on public.room_quiz_questions, public.question_attempts to authenticated;

create or replace function public.publish_room_quiz(p_room_id uuid, p_questions jsonb)
returns integer
language plpgsql security definer set search_path=public as $$
declare v_count integer;
begin
  if not public.is_room_host(p_room_id) then raise exception 'Host permission required'; end if;
  if jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) = 0 then
    raise exception 'Select at least one question';
  end if;
  delete from public.room_quiz_questions where room_id=p_room_id;
  insert into public.room_quiz_questions(room_id,position,question_data)
  select p_room_id, (item.ordinality - 1)::integer, item.value
  from jsonb_array_elements(p_questions) with ordinality as item(value, ordinality);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function public.get_room_quiz_question(p_room_id uuid, p_question_index integer)
returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_data jsonb; v_revealed boolean;
begin
  if not public.is_room_member(p_room_id) then raise exception 'Join this room first'; end if;
  select q.question_data, s.answer_revealed
    into v_data, v_revealed
  from public.room_quiz_questions q
  join public.game_state s on s.room_id=q.room_id
  where q.room_id=p_room_id and q.position=p_question_index;
  if v_data is null then return null; end if;
  if public.is_room_host(p_room_id) or coalesce(v_revealed,false) then
    return v_data;
  end if;
  return v_data - 'correct_answer' - 'explanation';
end $$;

create or replace function public.submit_quiz_answer(
  p_room_id uuid, p_question_index integer, p_answer text
) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  v_player public.room_players;
  v_room public.rooms;
  v_state public.game_state;
  v_question jsonb;
  v_attempt public.question_attempts;
  v_correct boolean;
  v_points integer;
  v_count integer;
begin
  select * into v_player from public.room_players
  where room_id=p_room_id and id=auth.uid() and is_host=false;
  if not found then raise exception 'Student membership required'; end if;

  select * into v_room from public.rooms where id=p_room_id and status='live';
  if not found then raise exception 'Game is not live'; end if;

  select * into v_state from public.game_state where room_id=p_room_id;
  if v_state.current_question_index <> p_question_index then raise exception 'This question is no longer active'; end if;
  if v_state.answer_revealed then raise exception 'Answers are closed'; end if;

  select question_data into v_question from public.room_quiz_questions
  where room_id=p_room_id and position=p_question_index;
  if v_question is null then raise exception 'Question not found'; end if;
  if nullif(trim(p_answer),'') is null then raise exception 'Enter an answer'; end if;

  if v_room.game_mode <> 'individual' and v_player.team_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_room_id::text || ':' || p_question_index::text || ':' || v_player.team_id::text, 0));
    if exists (
      select 1 from public.question_attempts
      where room_id=p_room_id and question_index=p_question_index and team_id=v_player.team_id
    ) then
      raise exception 'Your team has already answered this question';
    end if;
  end if;

  v_correct := lower(regexp_replace(trim(p_answer), '\\s+', ' ', 'g')) =
               lower(regexp_replace(trim(v_question->>'correct_answer'), '\\s+', ' ', 'g'));
  v_points := case when v_correct then coalesce((v_question->>'points')::integer,100) else 0 end;

  insert into public.question_attempts(room_id,question_index,player_id,team_id,answer,is_correct,points_awarded,graded_at)
  values(p_room_id,p_question_index,auth.uid(),v_player.team_id,trim(p_answer),v_correct,v_points,now())
  on conflict do nothing
  returning * into v_attempt;

  if v_attempt.id is null then raise exception 'Your team or account has already answered this question'; end if;

  if v_correct and v_room.game_mode <> 'individual' and v_player.team_id is not null then
    update public.room_teams set score=score+v_points where id=v_player.team_id and room_id=p_room_id;
  end if;

  return jsonb_build_object(
    'attempt_id',v_attempt.id,
    'is_correct',v_correct,
    'points_awarded',v_points,
    'message',case when v_correct then 'Correct answer!' else 'Not quite. Other participants may still answer.' end
  );
end $$;

create or replace function public.grade_quiz_answer(
  p_attempt_id uuid, p_is_correct boolean, p_points integer default null
) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  v_attempt public.question_attempts;
  v_room_mode text;
  v_new_points integer;
  v_delta integer;
begin
  select * into v_attempt from public.question_attempts where id=p_attempt_id;
  if not found then raise exception 'Answer submission not found'; end if;
  if not public.is_room_host(v_attempt.room_id) then raise exception 'Host permission required'; end if;

  select game_mode into v_room_mode from public.rooms where id=v_attempt.room_id;
  v_new_points := case when p_is_correct then coalesce(p_points,100) else 0 end;
  v_delta := v_new_points - v_attempt.points_awarded;

  update public.question_attempts
  set is_correct=p_is_correct, points_awarded=v_new_points,
      graded_by=auth.uid(), graded_at=now()
  where id=p_attempt_id returning * into v_attempt;

  if v_room_mode <> 'individual' and v_attempt.team_id is not null and v_delta <> 0 then
    update public.room_teams set score=score+v_delta
    where id=v_attempt.team_id and room_id=v_attempt.room_id;
  end if;

  return jsonb_build_object('attempt_id',v_attempt.id,'is_correct',v_attempt.is_correct,'points_awarded',v_attempt.points_awarded);
end $$;


create or replace function public.get_room_quiz_leaderboard(p_room_id uuid)
returns jsonb
language plpgsql security definer set search_path=public as $
declare v_mode text; v_result jsonb;
begin
  if not public.is_room_member(p_room_id) then raise exception 'Join this room first'; end if;
  select game_mode into v_mode from public.rooms where id=p_room_id;
  if v_mode='individual' then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.score desc,x.display_name),'[]'::jsonb)
      into v_result
    from (
      select p.id as player_id,p.display_name,coalesce(sum(a.points_awarded),0)::integer as score
      from public.room_players p
      left join public.question_attempts a on a.room_id=p_room_id and a.player_id=p.id
      where p.room_id=p_room_id and p.is_host=false
      group by p.id,p.display_name
    ) x;
  else
    select coalesce(jsonb_agg(jsonb_build_object('team_id',t.id,'name',t.name,'emoji',t.emoji,'score',t.score) order by t.score desc,t.name),'[]'::jsonb)
      into v_result from public.room_teams t where t.room_id=p_room_id;
  end if;
  return coalesce(v_result,'[]'::jsonb);
end $;
grant execute on function public.get_room_quiz_leaderboard(uuid) to authenticated;

create or replace function public.get_room_quiz_attempts(p_room_id uuid, p_question_index integer)
returns jsonb
language plpgsql security definer set search_path=public as $$
begin
  if not public.is_room_host(p_room_id) then raise exception 'Host permission required'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(a) order by a.submitted_at)
    from public.question_attempts a
    where a.room_id=p_room_id and a.question_index=p_question_index
  ), '[]'::jsonb);
end $$;

grant execute on function public.publish_room_quiz(uuid,jsonb) to authenticated;
grant execute on function public.get_room_quiz_question(uuid,integer) to authenticated;
grant execute on function public.submit_quiz_answer(uuid,integer,text) to authenticated;
grant execute on function public.grade_quiz_answer(uuid,boolean,integer) to authenticated;
grant execute on function public.get_room_quiz_attempts(uuid,integer) to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.question_attempts;
exception when duplicate_object then null; when undefined_object then null; end $$;
