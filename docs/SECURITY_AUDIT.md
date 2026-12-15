# FYKMOT Academy — Security Audit Checklist

This checklist is a practical release gate, not a formal penetration test or security certification. Run it against a non-production room first, using separate Host, Student A and Student B accounts/browser profiles.

## 1. Authentication and role boundaries

- [ ] Student can join using Supabase Anonymous Sign-In without Vercel account access.
- [ ] A user without a valid Host password session cannot create a room.
- [ ] A user without a valid Host password session cannot rename teams, move students, publish questions, control the timer, reveal answers, grade attempts or change scores.
- [ ] Expired Host authorization returns the user to Host unlock rather than silently retaining privileged controls.
- [ ] The Host password and service-role key are absent from frontend source, Vercel public variables, repository history and browser network responses.

## 2. Question and answer confidentiality

- [ ] Before Reveal, a Student's get_room_quiz_question response contains no correct_answer or explanation.
- [ ] A Student cannot request a future or past question index through get_room_quiz_question.
- [ ] A Student cannot SELECT rows directly from room_quiz_questions.
- [ ] A Student cannot SELECT legacy game_questions snapshots directly.
- [ ] In Individual Quiz, Student A cannot read Student B's question_attempts row or submitted answer.
- [ ] In Team Quiz, students can see only their own team's submissions, not other teams' answers.
- [ ] Host can view submissions only for rooms where the current account has an unlocked Host session and Host membership.

## 3. RPC authorization and validation

- [ ] publish_room_quiz rejects non-Hosts, empty question arrays and attempts to republish after the room has started.
- [ ] submit_quiz_answer rejects non-members, Host accounts, empty answers, closed questions and stale question indices.
- [ ] Team Quiz accepts no more than one answer per team per question, including simultaneous submissions.
- [ ] Individual Quiz accepts no more than one answer per student per question.
- [ ] grade_quiz_answer rejects non-Hosts and points outside the allowed range.
- [ ] set_room_timer, host_game_action, assign_room_player_team, rename_room_team and adjust_team_score reject non-Hosts.
- [ ] Room membership, team capacity and room capacity are enforced by database RPCs, not only by frontend controls.

## 4. Realtime and recovery

- [ ] Host and Student see the same active question index after a question transition.
- [ ] Timer start, pause and reset converge to the same server-derived time on two devices.
- [ ] Student refresh restores room, role, active question, reveal state and own submission lock.
- [ ] Host refresh restores room, active question, timer and current submissions.
- [ ] Temporarily disconnecting Wi-Fi and reconnecting causes the app to reload authoritative state.
- [ ] A late-joining Student cannot retrieve previous or future unrevealed answers.

## 5. Individual Quiz correctness

- [ ] Correct answers add the configured points; incorrect answers add zero.
- [ ] Host grading override updates the score without double-counting.
- [ ] Accuracy is correct / attempted, with zero attempts displayed as 0%.
- [ ] Current streak counts consecutive correct answers backward from the latest attempt and resets to zero after a latest incorrect answer.
- [ ] Leaderboard updates after submissions and Host grading changes.

## 6. Release evidence

For each release, record:

- Commit SHA and Vercel deployment URL.
- Supabase migration version applied.
- Test date, tester and browser/device combination.
- Pass/fail result for each relevant checklist item.
- Any known issue and its owner.

Do not describe the platform as production-certified solely because migrations ran or a Vercel build succeeded. Complete a multi-device rehearsal before a live camp.
