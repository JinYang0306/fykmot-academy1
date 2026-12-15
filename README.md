# FYKMOT Academy — Long-term Mathematics Olympiad Platform

A multi-year platform for Foon Yew Kulai Mathematics Olympiad Team. The project keeps the original React + TypeScript + Supabase game foundation and adds annual camp archives, a reusable resource library, appointed administrator access, camp-linked game rooms, and a deployment / backup runbook.

## Platform modules

- **Public Home** — public landing page and room entry point.
- **Camps** — annual editions (2026, 2027, 2028, …), with draft / published / archived status and optional registration links.
- **Lobby & Live Game** — six-digit room codes, four teams, buzzer flow, host controls, score adjustments.
- **Question Bank** — reusable question records and image attachments.
- **Resources** — published lecture notes, worksheets, solutions, videos and external learning links.
- **Leaderboard** — room team standings.
- **Admin** — appointed administrator access, camp publishing, resource publishing and platform maintenance reminders.

## Stack

- React 18 + TypeScript + Vite
- Supabase Auth, Postgres, Row Level Security, Storage and Realtime
- Vercel (or another static hosting provider) for the frontend

## 1. Local development

Requirements: Node.js 20+ and npm.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Without Supabase environment variables, the site runs in local preview mode. Preview data is not persistent and does not support cross-device play.

## 2. Create and configure Supabase

1. Create a project in the Supabase dashboard.
2. In **Authentication → Providers**, enable **Anonymous Sign-Ins** for student room participation. Keep email sign-in enabled for committee/admin accounts.
3. In **SQL Editor**, run these files in order:
   - `supabase/migrations/0001_init.sql`
   - `supabase/migrations/0002_long_term_platform.sql`
4. In **Project Settings → API**, copy the Project URL and publishable (or anon) key.
5. Put them in `.env.local`:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLISHABLE_OR_ANON_KEY
```

6. Restart the dev server.

**Never put a Supabase `service_role` / secret key in the browser, `.env.local` variables prefixed with `VITE_`, GitHub, or a public issue.** The browser must use only the publishable / anon key; database access is restricted by RLS and RPC checks.

## 3. Appoint platform administrators

Admin access is intentionally not available through public self-registration.

1. Open the Admin page and send a secure sign-in link to the committee member's email.
2. The member opens the link in the same browser and authenticates.
3. In Supabase **Authentication → Users**, copy the authenticated user's UUID.
4. In SQL Editor, appoint that exact user:

```sql
insert into public.platform_admins(user_id, display_name)
values ('AUTH-USER-UUID', 'FYKMOT Committee');
```

5. Refresh the site. The Admin page should now show the publishing controls.
6. To revoke access:

```sql
delete from public.platform_admins where user_id = 'AUTH-USER-UUID';
```

Only trusted committee accounts should be appointed. Admin membership is stored separately from student room membership.

## 4. Create the annual camp archive

1. Open **Camps** as an appointed administrator.
2. Create a new camp draft and give it a unique year/title.
3. Open **Admin → Camp publishing** and publish it when ready.
4. Hosts can select a published edition when creating a game room. Practice rooms can remain unassigned to a camp.
5. Add lecture notes, worksheets, solutions or video links in **Resources**. New resources start as drafts and must be published from Admin.

The database uses a stable camp UUID, so room and resource relationships do not depend on the year or display title.

## 5. Deploy

1. Push the project to a private or public GitHub repository (do not commit `.env.local`).
2. Import the repository into Vercel.
3. Framework preset: **Vite**; Build command: `npm run build`; Output directory: `dist`.
4. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to Vercel Environment Variables for Preview and Production.
5. Deploy and test the deployed URL from separate devices / browsers.

A custom domain can be connected later from the hosting provider. Keep the domain registrar account under committee ownership rather than an individual student's personal account.

## 6. Backups and continuity

For a sustainable committee-run platform:

- Use a Supabase plan and backup schedule appropriate to the value and volume of the data. Do not assume a free project is a permanent archival guarantee.
- Export the database regularly and keep a second copy in committee-controlled storage.
- Keep source code in a committee-owned GitHub organization/repository and require at least two maintainers.
- Record who controls the domain, hosting, Supabase project and recovery email in the committee handover document.
- Review `platform_admins` after every committee handover; revoke former administrators promptly.
- Test a restore procedure at least once per year before the next camp.
- Avoid collecting unnecessary student personal data. Use display names for game participation; obtain consent before publishing identifiable photos or results.

## 7. Current implementation status — important

This is an upgraded foundation, not yet a fully certified production competition system. The multi-year camp / resource / admin data model is added, and game rooms can be associated with a published camp. The original real-time buzzer and score controls remain in the project.

The feature branch now includes a durable room-session publisher, immutable per-session question snapshots, server-side Individual Quiz scoring statistics, reconnect state recovery, and tightened attempt privacy in migration 0010. Shared server-authoritative countdown, timer pause/reset and next-question timer synchronization are implemented in migrations 0008–0009.

Before using it for a high-stakes live event, the following still require end-to-end verification:

- Session publish, question snapshot integrity and cross-device session metadata.
- Individual Quiz scoring, accuracy, current correct-answer streak and Host grading override.
- Student and Host refresh / reconnect recovery, including timer and submission lock.
- RLS and RPC authorization using separate Host, Student A and Student B accounts.
- Concurrent submissions and the 25-student room capacity under realistic load.
- Full Jeopardy mode remains outside this release scope.
- A complete rehearsal with multiple phones and browsers.

Use docs/SECURITY_AUDIT.md as the release checklist and docs/COMMITTEE_HANDOVER.md for backup, restore and committee transition. A successful migration or Vercel build is not proof of production readiness; complete the multi-device rehearsal before a live camp.

## 9. Latest multiplayer hardening (feature branch)

- `0008_timer_and_host_hardening.sql` restores the Host-password check in room creation, adds a shared timer based on a server timestamp, validates question transitions, limits manual grading points, and restricts question-media uploads to unlocked Host sessions.
- `0009_host_team_assignment.sql` removes student-selected team assignment, auto-assigns the least-populated team on join, and adds a Host-only team-move action available while the room is waiting.
- `0011_flexible_team_sizes_25_students.sql` allows up to 25 students per room, removes per-team capacity limits, and continues auto-assigning new students to the currently smallest team.
- `0012_trainer_controlled_answer_grading.sql` stores student submissions as Pending with zero points; only explicit Host grading updates correctness and scores.
- `0010_sessions_individual_stats_recovery.sql` creates durable game-session records and question snapshots, adds Individual Quiz accuracy / streak statistics, restores attempt privacy between individual students, and exposes a safe session manifest for reconnect recovery.
- The repository's 0008 migration has also been corrected so the question RPC uses matching PostgreSQL dollar-quote delimiters.
- These migrations must be applied in order. Frontend code alone does not update the deployed Supabase schema.
- A room currently supports one membership per authenticated user across the platform. Creating/joining another room with the same account can move that membership; use separate browser profiles/devices for Host and Student testing.

## Project structure

```text
src/                         React application and Supabase client
supabase/migrations/          Ordered database migrations (0001–0012)
docs/                          Security audit and committee handover runbooks
.env.example                 Browser-safe environment variable template
```


## Question Bank and Live Quiz (feature branch)

This branch adds Excel/CSV question import and simultaneous Team Quiz / Individual Quiz submissions.

1. Apply `supabase/migrations/0004_live_quiz.sql` in the Supabase SQL Editor **after** `0001_init.sql` and `0002_long_term_platform.sql`.
2. Apply `0005_host_access.sql`, `0006_team_renaming.sql`, `0007_create_room_membership_upsert.sql`, `0008_timer_and_host_hardening.sql`, and `0009_host_team_assignment.sql` in numerical order. If 0001–0007 are already applied, run only 0008 and 0009; apply 0010 and 0011 afterward for the latest session, statistics, recovery and flexible team-size features, then apply 0012 to make answer grading Trainer-controlled.
3. In Question Bank, use **Import Excel** to import an `.xlsx`, `.xls`, or `.csv` file.
4. The first worksheet is read. Required columns: `Question` and `Correct Answer`. Optional columns: `Title`, `Topic`, `Difficulty`, `Points`, `Time Limit`, `Options`, `Explanation`, and `Media URL`.
5. Separate multiple choice options with a vertical bar, for example: `A | B | C | D`.
6. Select questions in Game Session Builder, create a Team Quiz or Individual Quiz room, then start the game from the Lobby.

A sample import sheet is provided at `docs/question-import-template.csv`. Team Quiz allows one submission per team per question; Individual Quiz allows one submission per student per question. Incorrect submissions do not block other teams/students. Student submissions remain Pending until the Trainer explicitly grades them with Correct / Wrong. Reveal Answer only publishes the answer and explanation; it does not grade submissions. Apply migration 0012 to enable this Trainer-controlled grading flow.

## 8. Shared Host password (feature branch)

Host access is protected by one shared password. The password is checked by a Supabase Edge Function and is never stored in the frontend or repository. Database host actions also check a time-limited authorization session, so hiding the Host button is not the only security barrier.

1. In Supabase **SQL Editor**, run `supabase/migrations/0005_host_access.sql` after `0001_init.sql`, `0002_long_term_platform.sql`, and `0004_live_quiz.sql`. Then apply the later migrations in numerical order.
2. In Supabase **Edge Functions**, create and deploy a function named `unlock-host` using the source at `supabase/functions/unlock-host/index.ts`.
3. In **Edge Functions → Secrets** (or the project's function secrets), add `HOST_ACCESS_PASSWORD` with a strong shared password. Do not put the password in GitHub, Vercel frontend variables, or chat.
4. Open the site, choose **Host**, enter the shared password, and verify. The authorization lasts 12 hours per signed-in user. Five consecutive incorrect attempts lock that user out for 15 minutes.
5. To change the password, update the `HOST_ACCESS_PASSWORD` secret and redeploy the Edge Function. Existing Host sessions expire within 12 hours.

The Supabase project automatically provides its URL and API keys to hosted Edge Functions. Never expose the service-role key to the browser.
