# Change set 5 — release operations

Scope: findings 01 (code only), 15 and 17, based on the approved change-set-4 lifecycle tree. No portal DOM adapter changes or production deployment.

## 15 — social query and polling contract

- Drizzle 0006 adds `social_summary(owner, revision, payload)`. Only zone, level, awarded badge IDs/dates and capped daily minute totals for the current week and any future logs are retained. No notes, grades, coursework, timetable, or location data. The minute total is computed at read time in the owner's time zone, including week rollover without a save.
- Planner writes update the summary in the same guarded transaction; failed CAS writes cannot publish a separate summary. The migration command backfills legacy accounts in bounded keyset pages without changing their planner. An account deletion also deletes its summary.
- Current member/edge/appearance state is joined at read time. A roster page contains at most 50 relationship rows; the next cursor is returned when another page exists. Detail reads check the current relationship in the same query. A fresh response reflects block, removal and sharing opt-out without a TTL. Connected clients see external changes on the next focus or social poll.
- Overview and ordinary saves request `?summary=1`, not the full roster. Same-scope outstanding requests coalesce; focus and visibility events are throttled. Social screens fetch cursor pages; room beats have their own scheduler. A blocked saved page is invalidated after the mutation.
- `tests/social-operations.test.ts` counts actual local libSQL execute calls, result rows, serialized response sizes and elapsed time, using 0/10/50/100 friends with large private notes. `tests/social-polling.test.ts` exercises real React hook transitions in an isolated DOM. Local timing is not a Turso latency/billing benchmark.

## 17 — verification

Lint excludes only the exact generated `public/pdf.worker.min.mjs` in addition to existing build directories. It intentionally uses a native image element in one shared private-photo helper: credentialed/private and blob images must not be cached or fetched through the optimization proxy. React rules remain enabled. Account-scoped preferences initialize when the planner mounts; class and location readings are keyed to their current scope, and request callbacks/clock subscriptions are stable. Mock messages, storage, and seats use explicit types.

The Node 22 CI workflow runs lint, check, production build, lint again and origin-verified package. Local Node and browser availability must be reported separately. The PDF worker is copied unchanged from the installed dependency; compare the two files by checksum. Do not treat JS DOM/mock worker tests as a real installed Chrome test.

## 01 — code changes and release constraints

Public sign-in and sign-up disclose independence and mailbox eligibility before the auth form, with public privacy, terms and support links. Set a monitored support address. Provider keys never belong in Git. Clerk verification still checks a verified primary McMaster email; a mailbox is not evidence of enrolment.

Source and extension release 0.3.0, protocol 2, companion contract 2.1. Pairing and status checks reject mismatched origins or contract claims (HTTP 426). The package verifier checks the exact host/ordinary permissions, version, origin, entry point and actual extracted ZIP. The test origin is reserved for packaging checks. Keep staging and production origins and databases separate. Do not attach prior pilot data to a different Clerk identity by matching email or handle alone.

## Pre-staging integrity follow-up

- Back up the staging database and run `npm run db:migrate` before using the new build. Migration 0007 adds a nullable unique push revocation token; existing subscriptions acquire one on their next authenticated status check. New registrations rotate their token. Failed unregistration is queued locally, retried on page load, focus or connectivity recovery, and can revoke only that registration. Legacy subscriptions without a cached token can be retried by endpoint hash when the original account returns. Clearing browser storage manually discards the local retry queue.
- Set `LOCK_IN_ORIGIN` to the exact staging origin, build the website and package the companion for that same origin. Do not install the production-origin package into a different staging origin. Confirm the contract and origin in the returned paired config before enabling automatic sync; test a mismatched package and verify no university portal visits.
- In the first-import exercise, exclude a course in Avenue, re-run Mosaic, then explicitly include it in the remaining preview. Verify that its course and selected items persist, and Avenue is not silently re-approved.
- In the restart exercise, start Chrome offline with automatic sync enabled, reconnect, and wait for the next alarm. Disabling navigation must prevent stale open tabs from updating the planner. A signed-out popup must not reveal the cached account or diagnostic details.
- In the account exercise, interleave a stale reset and fresh save, group-member removal and room entry, friend requests/invites and account deletion. Disconnect push while offline, sign out, reconnect on the sign-in page and confirm the queued registration is removed. Register again under a second account and replay the old token; only the old registration may be affected.

## Final release exercise (manual staging gate)

Use two disposable authorized accounts, separate browser profiles, fresh staging database and the packaged staging-origin extension. Never modify real course data or open assessment attempts.

1. New student: visit both public notices; verify eligible and ineligible identities, two independent empty planners, setup failed-save recovery, sign-out/in.
2. First import: independently review two good sources while one fails; check per-source approval and explicit zero-unit exclusions; compare saved revision and records.
3. Scheduled update: close popup, add synthetic work to isolated portal fixtures, watch the next alarms collect one new item per source, then an unchanged scan; no duplicate records.
4. Stale tabs and restart: open stale student tabs; verify the fresh temporary tab, browser restart and durable continuation after lost acknowledgement, leaving student tabs unchanged.
5. Deadline correction: original → replacement → reversal; check one prompt, no stale prompt, and preserved progress.
6. Real portals: read-only independently count eligible Avenue, ChildsMath and Mosaic records against the installed companion; explain every discrepancy and wrong-term/sign-in status.
7. Calendar: real representative week, break, moved room, cancellation and DST check; preserve attendance.
8. Concurrent devices: two devices edit, approve, start room and try reset; verify revision/seat binding, no orphan and no double credit.
9. Account lifecycle: pair, revoke, sign out, switch user, export and delete disposable account; test Blob outage/retry, push failure and identity deletion procedure.
10. Social load: Turso 0/10/50/100 friends, empty/populated plans, several tabs, idle Overview and occupied table; capture query count, bytes, p50/p95 latency, cost and privacy update/clock behavior.
11. Recovery: rehearse failed deployment, pause each adapter independently, preserve pending reviews, restore verified staging backup; verify planner stays readable.

Hold open beta until installed Chrome and every enabled blocker pass in staging. Keep confirmed data readable, and pause automatic writes before restoring a backup. A failed scan is not grounds to reset users' plans.
