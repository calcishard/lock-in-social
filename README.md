# Lock In!

Plan a semester, run a focus timer and collect medals with friends. Everyone starts with a blank planner. Bring your own courses, timetable and study goals.

**Friends need accounts on the same server.** Two separate installations have separate databases. This repository contains a self-hosted React and Node app. You can use the planner and social features without ChatGPT or a school account.

## Run locally

Install Node.js 24 or newer with npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The development command builds once and starts the server. Restart it after editing the source. SQLite creates the database automatically.

Create a username and a password of at least 12 characters. Save your password in a password manager. This version has no email recovery. Choose your term, first and last dates, time zone, daily study goal and 1–16 courses. The school field is optional. You can add or rename courses in Settings. Renaming a course keeps its history. Each account has one active planner.

## Your first week

- **Overview** shows today's plan, upcoming work, streak and earned medals. Use **Edit profile** to change the banner, avatar and colour theme.
- **Add item** lets you enter a class, assignment, reading, test or note. Select a course shortcut to see just that course. Add release dates to put assignments on the plan from day one.
- **Import & sync** accepts calendar files, pasted dates and text-based syllabus PDFs. Choose Timetable for a class calendar. Check the preview before importing. Scanned pages may need text pasted manually.
- **Daily planner** is where you start the timer, log minutes and mark a review. Finish your timer on the device where you started it. Saved work follows your account. Return to the tab to refresh changes from another device.
- **Timetable** shows the selected week. Optional check-in uses a room pin you save during class and a fresh location reading within 40 metres. You can forget pins in Settings.
- **Exam plan**, **Practice**, **Grades** and **Progress** help you adjust study time and review your results. Grades and study logs are self-reported.

## Study together

1. Open **Friends** and copy your username. A classmate can enter it with or without the @.
2. Accept or decline under **Requests**. Senders can cancel pending requests. Only accepted friends can open each other's profiles. Select **Preview my profile** to see what they see.
3. In **Sharing**, add a bio and choose whether to share your running timer status or join the weekly board. Both options start off. Friends can start their own timer alongside yours without seeing your subject. Presence expires if the timer stops sending updates. The board counts up to four hours a day and resets Monday in each person's time zone.
4. Open **Achievements** to see all 18 medals, from five minutes of study to a 90-day streak or 500 hours. Tap a medal for its requirements. The server awards medals when you save. They stay on your profile after later edits.

Friends can see your username, bio, theme, pictures, level, earned medals and unlock dates. Their view excludes your school, timetable, subjects, grades, notes, locations, individual study logs and locked-medal progress. Requests reveal usernames only. There is no public profile directory. Removing a friend revokes access on the next request. Blocking also stops new requests. Unblocking leaves the two accounts disconnected. As with any shared image, removing access cannot recall a copy someone already saved.

To try this on one computer, create two accounts in separate browser profiles or use one private window. Send a request, accept it in the other window and log five minutes to earn First spark. Refresh Friends to see the medal.

## Optional connections

Calendar subscriptions support selected Avenue and Outlook timetable feeds. ChildsMath has a separate import option. Other schools can use file imports or a compatible agent. No portal accounts, personal feeds, existing registrations or scheduled tasks are included.

To use an agent, open **Settings → Connect a compatible MCP client**. Create a personal token and store it in the client's secret settings. Configure the client to send JSON-RPC POST requests to `/mcp` on this server with an Authorization bearer header. The client must support bearer tokens and be able to reach the server. A token grants access to your planner tools. Never paste it into a prompt, issue or repository. Revoke or replace it in Settings.

Available tools include `read_planner`, `sync_course`, `refresh_calendars`, `sync_childsmath`, `save_practice_exam` and `send_daily_brief`. The agent needs separate authorized access to source material. Use a stable source ID per item, the configured course code and term-local dates and times. Verify imports with a readback. Automated checks and daily push summaries require a separate scheduler. Test with fictional records before connecting personal accounts.

## Host a small private group

Run `npm ci`, `npm run build` and `npm start` from the repository root. Use one Node process, a persistent writable disk and an HTTPS reverse proxy. Static hosting alone cannot run the account service. Set environment variables in the host's configuration before starting.

| Variable | Purpose |
| --- | --- |
| APP_ORIGIN | Exact HTTPS origin people will visit, with no path. Defaults to the local development URL. |
| HOST | Defaults to 127.0.0.1. Set to 0.0.0.0 only on a protected network behind the proxy. |
| PORT | Internal port, default 3000. |
| LOCKIN_DB | Database path, default data/lockin.sqlite. Use a persistent volume. |
| INVITE_CODE | Set a private registration code before inviting a group. Without it anyone who reaches the server can register. |

The server stores password hashes and session digests. The operator can read the database, including private feeds, images and saved room coordinates. Restrict access to the database, encrypt storage and backups, and test restores. Keep database files, secrets and logs out of Git. Set request limits at the proxy. Before opening registration to the public, plan account recovery and deletion, moderation, data retention, security review and capacity testing.

## Development

Run `npm run check` for TypeScript and `npm test` to rebuild and run the isolated test suite. Tests use an in-memory database and fictional accounts. They cover sign-in over HTTP, account isolation, friend permissions, image access, blocking, medals, calendar parsing and sync updates. External school logins, device location and push delivery need separate device testing.

The UI starts in main.tsx and page.tsx. The social screens live in community.tsx. Change medal requirements in achievements.ts. The server checks friendships in friends-api.ts and appearance-api.ts. Database setup is in schema.sql and store.ts.

MIT licensed. See [LICENSE](LICENSE) and the [Nunito font licence](nunito-LICENSE.txt).
