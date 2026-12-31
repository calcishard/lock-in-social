import { refreshCalendar } from "../app/academic-calendar/store";
import { databaseConfig, getClient } from "../db";

// Preview deployments have no automatic Vercel cron invocations. Bootstrap
// the central public calendar after migrations, without making user requests
// fetch it. Never run this deployment helper against the production database.
if (process.env.VERCEL_ENV !== "preview")
  throw Error("Academic calendar bootstrap is preview-only.");
databaseConfig(process.env);
try {
  const result = await refreshCalendar();
  // An unavailable Registrar is not a build failure. The saved status and
  // retained last-known-good snapshot support the manual onboarding fallback.
  console.log("Preview academic calendar:", result.outcome);
} finally {
  getClient().close();
}
