# Academic calendar and term presets

The campus-wide Registrar calendar is public, shared data, not a student's portal
data. The source is the McMaster Office of the Registrar dates and deadlines
page. `app/academic-calendar/registrar.ts` validates the actual sessional tables,
including the explicit year, weekday, dates, term range and required rows.
Unrecognized structure fails closed. The verified data has a central revision,
attempt time, verification time and status. Dates are Toronto civil dates, never
browser-local UTC timestamps.

## Refresh and environment safety

- The additive migration creates `academic_calendars`. One row represents the
  university, with ordered refresh generations and lease recovery; concurrent
  or delayed refreshes cannot replace newer committed results.
- `GET /api/cron/academic-calendar` requires the environment's `CRON_SECRET`
  bearer token. The once-daily UTC Vercel cron is Hobby-compatible. Configure a
  random secret in production before promotion; do not put it in Git.
- Vercel cron invocations target production only. Preview build configuration
  migrates only the explicitly configured isolated preview database, then runs
  `npm run calendar:refresh:preview`. The helper refuses non-preview execution
  and uses the existing preview database guard. A failed public source fetch
  retains the last verified calendar; onboarding still has a manual fallback.
- Status and verified terms are accessible to authenticated students via
  `GET /api/academic-calendar`. A student request never fetches the Registrar.
  A deployment can advance the preview calendar at most once per day apart
  from an expired in-progress lease. Monitor refresh failures and verify
  future academic-year source layout changes before changing the parser.
- After a successful preview deployment, review build logs for the migration
  and bootstrap outcome, verify the calendar route and settings UI, and test
  with a non-production account. Preview can share Clerk identities with
  production; avoid destructive account actions.

## Planner and companion semantics

The term label, explicit portal term, planning date range, immutable semester ID,
and official verified calendar are separate concepts. New students can adopt
official dates, then customize their start/end dates. Existing configurations
are not silently changed. Standard non-teaching dates can be opted out for
faculty/program-specific schedules. Full-term Spring/Summer is labelled as
such; do not infer shorter-session schedules.

The planner keeps official exceptions separate from manually supplied breaks.
Only clean future generated Mosaic weekly meetings are suppressed; one-off,
edited, historical, attended or note/conflict-bearing records are retained.
Previously stored suppressed meetings retain their IDs in server-owned held
storage; restored future meetings respect duplicates and exclusions. Explicit
ICS feed events and course-specific cancellations/moves remain authoritative;
they are not guessed from the Registrar. The original source may restore a
previously omitted occurrence on the next sync if an official exception changes.
The companion's existing `nonTeachingDates` field carries the effective union.
Changed effective dates increment the existing sync configuration version;
stale uploads are rejected rather than reconciled against new break dates.
The calendar revision guard prevents a concurrent refresh and planner commit
from silently disagreeing.
