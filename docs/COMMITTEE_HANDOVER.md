# FYKMOT Academy — Committee Handover & Recovery Runbook

This document is the operational handover checklist for the next FYKMOT committee. Keep it in the committee-owned repository and update the named role holders after each camp.

## 1. Systems and ownership

Record the current owner and at least one backup maintainer for each service. Do not put passwords, API secrets, recovery codes or service-role keys in this file.

| System | Committee owner | Backup maintainer | Recovery email / notes |
|---|---|---|---|
| GitHub repository | To be assigned | To be assigned | Keep at least two maintainers |
| Supabase project | To be assigned | To be assigned | Store project reference in committee password manager |
| Vercel project / domain | To be assigned | To be assigned | Keep billing and domain renewal under committee control |
| Host password | To be assigned | To be assigned | Share through an approved password manager only |
| Camp materials / exports | To be assigned | To be assigned | Keep a second copy in committee storage |

## 2. Before each camp

- Confirm at least two committee members can access GitHub, Supabase and Vercel.
- Confirm the active deployment uses the intended feature branch / approved release commit.
- Confirm Supabase Anonymous Sign-Ins are enabled for student participation.
- Confirm the unlock-host Edge Function is deployed and its HOST_ACCESS_PASSWORD secret is set in Supabase, not in frontend variables or GitHub.
- Review platform_admins; remove accounts belonging to former committee members.
- Confirm the Supabase backup/export schedule and available storage.
- Run the security and multi-device checklist in SECURITY_AUDIT.md.
- Test Host and Student accounts in separate browser profiles or devices.

## 3. Database backup

Use one of the following approved methods and record the date, project, operator and result in the committee's private operations log.

### Supabase dashboard export / backup

1. Open the correct Supabase project.
2. Check the project's current backup options and retention in the dashboard; availability depends on the subscription.
3. Create or download a database backup/export using the options available to that project.
4. Store the export in committee-controlled storage with restricted access.
5. Keep a second copy in a separate storage location.
6. Never store the Supabase service-role key alongside the export.

### Supabase CLI / PostgreSQL dump

A maintainer with approved database credentials may use the Supabase CLI or PostgreSQL pg_dump to export the database. Use a secure local environment or approved secret manager; do not paste database passwords or connection strings into GitHub, chat, issue trackers or this document.

~~~bash
pg_dump --format=custom --no-owner --no-acl \
  --dbname="$DATABASE_URL" \
  --file="fykmot-db-YYYY-MM-DD.dump"
~~~

The database URL must be supplied through a secure local environment variable. A database dump does not automatically include every Storage object, Edge Function deployment, project setting or Vercel setting.

## 4. Storage and application backup

- Export or separately copy files from the Supabase Storage buckets used by the project, including question-media and camp-resources.
- Keep the source repository in GitHub; do not treat a Vercel deployment as the source-code backup.
- Record the deployed Vercel commit and environment-variable names. Never export secret values into the handover document.
- Keep teaching materials and question-import source files in committee storage, with appropriate access controls.

## 5. Restore rehearsal

At least once per year, and before a major camp if practical:

1. Create or designate a non-production Supabase project for the rehearsal.
2. Restore the database export into that project using the documented Supabase/PostgreSQL restore procedure.
3. Restore required Storage objects separately.
4. Configure the test frontend with the rehearsal project's URL and publishable/anon key only.
5. Deploy or run the application against the rehearsal project.
6. Verify Host unlock, room creation, Student join, team assignment, session publish, timer, answer submission, reveal, leaderboard and reconnect.
7. Record failures and update this runbook.

Never test a restore by overwriting the live competition project.

## 6. Committee transition

- Add the incoming maintainers to GitHub, Supabase and Vercel using their own accounts.
- Verify each incoming maintainer can sign in before removing outgoing access.
- Rotate the shared Host password at handover; update the Supabase Edge Function secret and redeploy unlock-host.
- Review and update platform_admins in Supabase.
- Remove former maintainers' access and sessions after confirming the new team has working access.
- Transfer domain renewal, billing contacts and recovery email ownership to committee-controlled accounts.
- Review student data retention and delete data that is no longer needed, subject to the committee's retention policy.

## 7. Incident response

If a credential or secret may have been exposed:

1. Restrict access to the affected account or service.
2. Rotate the affected credential in its source service.
3. Redeploy any Edge Function that uses the rotated secret if required.
4. Review recent access and deployment activity.
5. Record the incident and corrective action in the committee's private operations log.

Do not paste secrets into a support chat or commit them to the repository.
