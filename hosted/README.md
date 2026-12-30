# Lock In! Social

A private semester planner with friends, opt-in group rankings, medals and live study tables. Each signed-in user has a separate planner. The illustrated classmates are fictional. This project is independent of any personal semester Site and its scheduled imports.

## Which version should I edit?

This folder holds the hosted Social app from version 7 (source `7f1f1e4`). Work from `hosted/` for the study rooms, group leaderboards, 20 medals and modular planner. Its server relies on Site identity, D1 and R2. The [repository root](../README.md) remains the independent Node and SQLite edition with password sign-in and an MCP server. Each edition has its own package lock, tests and data.

Run all commands below **inside this directory**. For a new Site, keep its own project ID when copying the DB and BUCKET bindings from `.openai/hosting.json`. Replace the example push subject in `app/server/push.ts` with the deployment's HTTPS contact URL before enabling push. Use the managed host to supply authenticated headers. Do not expose the development server directly. This source copy does not include accounts, local databases, credentials or the private deployment ID. A GitHub commit here does not redeploy the Site.

## Assignments and review

In Assignments & review, switch between This day and All work. Group by course and filter by type, or group by type and filter by course. Automatic review starts 7 days before a test or quiz under 10% or with no recorded weight, 10 days ahead for 10% to under 20%, and 14 days ahead for 20% or more. Midterms and finals always get 14 days by default. Choose Custom date in the editor to override this. The daily plan and workload forecast use the same start date and exclude the assessment day.

## Start with the feature

Paths below are relative to `app/`. Read the row for your change before opening the main planner.

| Change                      | Start here                                                 | Follow up                                                                                                              |
| --------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Solo timer display or pause | `planner/timer.tsx`                                        | `planner.tsx` starts, restores and stops sessions. `planner/use-dialogs.tsx` records minutes.                          |
| Timetable week              | `planner/timetable.tsx`                                    | `planner.tsx` owns the selected date. `shell/navigation.tsx` displays its week.                                        |
| Daily blocks or exam pacing | `planner/study-plan.ts`, `planner/pace.ts`                 | `planner/schedule.tsx`, `planner/exam-plan.tsx`                                                                        |
| Course or assignment        | `planner/course.tsx`, `planner/item-editor.tsx`            | `planner/selectors.ts` indexes classes, exams and upcoming work.                                                       |
| Progress, grades or awards  | `planner/selectors.ts`, `planner/progress-math.ts`         | `social/achievements.ts` defines medals. `social/badge-shelf.tsx` draws them.                                          |
| Attendance                  | `planner/check-in.tsx`                                     | `planner/location.ts` checks time. `planner/attendance.ts` checks the fix. `api/location/route.ts` records attendance. |
| Calendar or file import     | `sync/imports.ts`, `sync/childsmath.ts`                    | `sync/merge.ts` handles duplicates and changes. `server/feeds.ts` reads subscriptions.                                 |
| Profile, theme or banner    | `profile/study-profile.tsx`, `profile/profile-editor.tsx`  | `profile/appearance.ts`, `api/appearance/route.ts`                                                                     |
| Friends and groups          | `social/friends.tsx`, `social/groups.tsx`                  | `api/friends/`, `api/groups/`, `server/circle.ts`, `server/group-store.ts`                                             |
| Study tables                | `social/rooms/rooms.tsx`, `social/rooms/use-study-room.ts` | `room-model.ts` in the same folder defines messages. `api/rooms/route.ts` owns sessions.                               |
| Setup and privacy           | `settings/semester-form.tsx`, `settings/privacy.tsx`       | `api/control/route.ts` handles data controls.                                                                          |

## Follow an edit

1. `page.tsx` reads the Site identity. `entry.tsx` handles onboarding and binds the active handle. `planner.tsx` composes the screens. Named pages use a typed key from `shell/navigation.tsx`. A number selects a course, including course zero.
2. A screen creates a new semester snapshot. Replace changed arrays, especially `items`, so memoized indexes update. Keep pure calculations outside React. Import shared types from `model.ts` and date helpers from `dates.ts`.
3. `planner/use-planner.ts` shows the edit immediately and serializes saves. `client.ts` attaches the handle so a stale tab cannot write into a different account.
4. `api/semester/route.ts` authenticates, validates and checks the revision. `server/store.ts` updates D1 only if the saved revision still matches. A 409 preserves the local draft until the user chooses to reload. Never silently retry by overwriting a newer snapshot.
5. For a new screen, register the page in the appropriate section of `shell/navigation.tsx` and render its component in `planner.tsx`. Keep style overrides in `styles/` and preserve the import order in `layout.tsx`.

## Data contracts

- `Item.c` is a zero-based index into `courses`, `names` and `times`. Logs use `key(day, c)`. Reordering courses requires remapping every indexed reference.
- Semester dates use YYYY-MM-DD and 24-hour HH:mm in the configured time zone. Timer elapsed values are milliseconds. Study logs and workload estimates are minutes.
- Imports use stable source IDs within a course and item type. A date change should prompt review. Protect completed work and attendance. Calendar links and user-supplied files are inputs. A parser alone does not provide a signed-in university connection.
- The server owns awards, study table credit and attendance writes. Proximity is a device-side check for personal logging. New pins stay on the device. The server checks the class window and receives a match flag. Keep coordinates, notes and raw semester payloads out of social responses.
- Enforce friendship, blocking, group membership and sharing preferences on the server. Group totals count at most 240 minutes per day. Fictional peers live in `server/circle.ts`.
- D1 stores semesters, private settings, memberships and sessions. R2 holds profile uploads. Preserve `.openai/hosting.json` and existing migrations. Edit `db/schema.ts` and run `npm run db:generate` only when the schema changes.

## Run and verify

Use Node 22.13+ and npm from the project root. The app uses React, Vinext and a Cloudflare Worker. Full interactive use needs the trusted Site sign-in environment with D1 (`DB`) and R2 (`BUCKET`). The tests run without a signed-in account.

```sh
npm run install:ci
npm run check
npm run build
```

Run `npm run format` to apply Prettier. `npm run check` verifies formatting, type checks and runs the tests. Use `npm test` for a fast loop. The build copies the matching PDF worker from the locked dependency. Leave generated output out of source control.

For a fresh local preview, build first. Apply the SQL files in `drizzle/` in numeric order, once each. Run this command for each pending file, substituting its path.

```sh
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_big_excalibur.sql
```

Use the managed preview inside Sites. For standalone development use `npm run dev` or `npm start` for the built Worker. A plain local server lacks the hosted identity provider. Keep test accounts and sample data in local storage or the local preview database.

Before releasing, check the affected path with a fictional semester. Save and reload a course, change timetable weeks, reimport a calendar, and check the relevant social view with sharing disabled. If changing persistence, verify a stale revision returns 409.
