# Lock In Social

An independent study planner for McMaster students: coursework, study plans, attendance, exam review, achievements, friends, groups and study tables. The companion extension imports supported student-facing listings without storing university credentials.

## Architecture

- **Next.js (App Router) on Vercel:** UI and authenticated route handlers in `app/api`. There is no separate always-on application server.
- **Turso (libSQL):** persistent SQLite-compatible database. Drizzle schema and versioned migrations are in `db/` and `drizzle/`. `db/sql.ts` handles parameterized raw SQL and atomic batches. Planner writes retain revision-based compare-and-set checks.
- **Clerk:** verified McMaster email sign-in via a one-time email code. Server-side authorization uses signed sessions and a verified primary `@mcmaster.ca` address. A mailbox is not proof of enrolment.
- **Vercel Blob:** private image storage. All photo access is brokered by authenticated application routes; direct public blob URLs are not used.
- **Companion:** Manifest V3 extension. No ChatGPT account, Chat2L or Sites service is needed. Browser-side university sessions are used only to read supported user-facing listing pages. Background checks require Chrome running and active portal sessions.
- **PWA:** service worker and Web Push; existing revision polling stays in place. Notifications require opt-in and the correct production origin.

## Local development

Use Node.js 22.13 or newer (Vercel project runtime: 22.x). Copy `.env.example` to `.env.local`; do not commit the latter.

```sh
npm ci
npm run db:migrate
npm run dev
```

For isolated DB development use `TURSO_DATABASE_URL=file:./local.db` instead; do not point tests at a real database. Set Clerk development keys for local sign-in. Without keys the app displays a setup message and APIs reject unauthenticated requests. A private Blob store is required for image operations.

```sh
npm run check
npm run build
```

## Deploy to Vercel (fresh pilot)

1. Create a project from the migration branch in Vercel. Framework: Next.js. Root: repository root. Set Node.js 22.x. Do not deploy the Sites branch. Use preview access restrictions during setup.
2. Create a new empty Turso database, preferably in a nearby region. Generate a database token and copy its URL and token into Vercel's Environment Variables. Put the same values in a secure local `.env.local` only for migration. Run `npm run db:migrate` **against the intended staging database first**, then the new production database before opening the pilot. Re-running applies pending tracked migrations and idempotently backfills compact social summaries. Do not migrate automatically on every deployment or run against the old Sites database.
3. Create a Clerk application. For the private pilot use development keys with a controlled test cohort. In User & authentication, enable required email and email verification code for sign-up/sign-in; disable password, social connections and other sign-in methods. Enable the `mcmaster.ca` domain allowlist if available. The app independently checks the verified primary email domain even if dashboard restrictions are misconfigured. Set the sign-in/sign-up URLs listed in the template.
4. Connect a **private** Vercel Blob store in the project's Storage tab. Vercel injects `BLOB_READ_WRITE_TOKEN`.
5. Set `LOCK_IN_ORIGIN` to the final HTTPS origin. Deploy after environment variables are set. Open the sign-in page, receive a real McMaster verification code and confirm that a new account has an empty planner. Use a second test account to verify data isolation and friend/group permissions. Before public launch, purchase a custom domain and follow Clerk's production DNS setup; production Clerk does not support `*.vercel.app` as the application domain.
6. Run the companion package command with the actual deployed origin:
   ```sh
   npm run extension:package -- https://your-project.vercel.app
   ```
   Load `outputs/extension` unpacked via `chrome://extensions` (Developer mode). The script also outputs a ZIP when the `zip` utility is installed. This rebuilds the host permission, worker target and review link for the destination. If the origin changes, rebuild, reload and re-pair. Do not use the old Sites companion or publish a package with the placeholder origin.
7. Verify initial import review, excluded courses, repeated background checks, profile theme switching, attendance, push subscriptions and account deletion with two accounts. No old users, course data, or demo friends are seeded.

### Environment variables

| Variable | Purpose |
| --- | --- |
| NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY | Clerk public frontend key |
| CLERK_SECRET_KEY | Clerk server authentication key |
| NEXT_PUBLIC_CLERK_SIGN_IN_URL | `/sign-in` |
| NEXT_PUBLIC_CLERK_SIGN_UP_URL | `/sign-up` |
| TURSO_DATABASE_URL | Remote database URL |
| TURSO_AUTH_TOKEN | Database access token |
| BLOB_READ_WRITE_TOKEN | Private Blob store read/write token |
| LOCK_IN_ORIGIN | Final HTTPS application origin |
| LOCK_IN_SUPPORT_EMAIL | Monitored pre-login support address |

Store secrets in Vercel / local ignored environment variables; never expose them in frontend code, GitHub, the extension or shared logs. Use separate databases and provider instances for preview and production.

## Operating the pilot

- Review provider usage and limits, alerts and encrypted backups. App data is not a backup of authentication or object storage.
- Email ownership is not current enrollment or university endorsement. Do not claim official McMaster integration. Never collect MacID passwords or university session tokens.
- Sign-in account deletion is currently separate from deleting the study planner profile: operators must delete the Clerk identity upon a verified account-erasure request. Add a fully self-service auth deletion workflow before a broad launch.
- Set `LOCK_IN_SUPPORT_EMAIL` to a monitored operator mailbox before opening the beta; verify that support, privacy and deletion requests reach the operator. The public notices can be read without signing in.
- Database migrations, auth, Blob and installed Chrome behavior require a real hosted smoke test before launch. The local build and tests do not verify provider credentials, email delivery, or production access.
- No old Sites data has been migrated. Keep the original deployment available until the pilot passes, and never connect a new deployment to the old database.

## Release verification (0.3.0)

Run these commands on Node 22 from an isolated checkout. Do not set production secrets for CI. Use a separate staging origin for any installed browser test.

```sh
npm ci
npm run lint -- --max-warnings=0
npm run check
npm run build
npm run lint -- --max-warnings=0
LOCK_IN_ORIGIN=https://lock-in-cs5.test npm run extension:package
```

The `.test` ZIP is for packaging verification only. Replace `LOCK_IN_ORIGIN` with the intended staging deployment to test real Chrome; the production ZIP must use the production origin. Verify `outputs/Lock-In-Companion.build.json` (commit, version, origin, SHA-256) against the archive. The script extracts and validates the ZIP and rejects origin mismatches, placeholder origins and unexpected permissions. Existing testers must install the new package and pair to the matching site; protocol 2 remains the write contract.

Schema 0006 adds only derived social summary records. The migration command performs a resumable, revision-fenced backfill and does not alter plans or relationships. Run it **before serving 0.3.0**. Summary writes are part of the same transaction as planner changes; deleting an account deletes its summary. The Friends endpoint now uses a 50-relationship cursor page and compact summaries; profile details are retrieved on demand. Off-social pages request only badge and invite counts plus the viewer's compact profile. See `docs/change-set-5-operations.md` for verification scope and staging gates.
