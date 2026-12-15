-- 0012: defer answer grading until the Host explicitly grades submissions.
-- Student submissions are stored as Pending. Correctness and points are assigned
-- only by grade_quiz_answer when the Host clicks Correct or Wrong.

create or replace function public.submit_quiz_answer(
  p_room_id uuid,
  p_question_index integer,
  p_answer text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_player public.room_players;
  v_room public.rooms;
  v_state public.game_state;
  v_question jsonb;
  v_attempt public.question_attempts;
begin
  select * into v_player
  from public.room_players
  where room_id = p_room_id
    and id = auth.uid()
    and is_host = false;

  if not found then
    raise exception 'Student membership required';
  end if;

  select * into v_room
  from public.rooms
  where id = p_room_id and status = 'live';

  if not found then
    raise exception 'Game is not live';
  end if;

  select * into v_state
  from public.game_state
  where room_id = p_room_id;

  if v_state.current_question_index <> p_question_index then
    raise exception 'This question is no longer active';
  end if;

  if v_state.answer_revealed then
    raise exception 'Answers are closed';
  end if;

  select question_data into v_question
  from public.room_quiz_questions
  where room_id = p_room_id and position = p_question_index;

  if v_question is null then
    raise exception 'Question not found';
  end if;

  if nullif(trim(p_answer), '') is null then
    raise exception 'Enter an answer';
  end if;

  if v_room.game_mode <> 'individual' and v_player.team_id is not null then
    perform pg_advisory_xact_lock(
      hashtextextended(
        p_room_id::text || ':' || p_question_index::text || ':' || v_player.team_id::text,
        0
      )
    );

    if exists (
      select 1
      from public.question_attempts
      where room_id = p_room_id
        and question_index = p_question_index
        and team_id = v_player.team_id
    ) then
      raise exception 'Your team has already answered this question';
    end if;
  end if;

  insert into public.question_attempts(
    room_id,
    question_index,
    player_id,
    team_id,
    answer,
    is_correct,
    points_awarded,
    graded_at
  )
  values (
    p_room_id,
    p_question_index,
    auth.uid(),
    v_player.team_id,
    trim(p_answer),
    null,
    0,
    null
  )
  on conflict do nothing
  returning * into v_attempt;

  if v_attempt.id is null then
    raise exception 'Your team or account has already answered this question';
  end if;

  return jsonb_build_object(
    'attempt_id', v_attempt.id,
    'status', 'pending',
    'message', 'Answer submitted. Waiting for the Trainer to review it.'
  );
end;
$$;

revoke all on function public.submit_quiz_answer(uuid, integer, text) from public, anon;
grant execute on function public.submit_quiz_answer(uuid, integer, text) to authenticated;
