import { Logo } from "@/app/shell/logo";
import { BookOpen, CalendarDays, ShieldCheck } from "lucide-react";

export function Policies({ expanded = false }: { expanded?: boolean } = {}) {
  return (
    <div className="notices">
      <details id="privacy" open={expanded || undefined}>
        <summary>Privacy notice</summary>
        <p>
          Lock In is an independent study planner. Your account links your
          username to a private planner. Clerk verifies your McMaster email and
          manages sign-in sessions. Lock In uses Turso for planner data and
          private Vercel Blob storage for images. The service stores what you
          add, including coursework, schedules, notes, study logs, profile
          images, preferences and reports. Calendar subscription URLs can give
          access to the source calendar and are saved on the server until
          removed. Prefer a file import if you don’t want a link stored.
        </p>
        <p>
          Friends can see your profile, level and medals. Live timer status and
          weekly totals are optional. At a study table other participants can
          see your username, timer and reactions. Group members see who joined.
          Sharing your hours with groups is optional. New classroom pins stay in
          the current browser. Older server pins can be removed in Settings.
        </p>
        <p>
          The operator can access stored records to maintain the service and
          review reports. Hosting providers process data to run it. Enabled
          notifications use your browser’s push service. Connected calendar
          providers receive refresh requests. Lock In does not sell your data or
          send course files to an AI model for planning.
        </p>
        <p>
          Records stay until you remove them or delete the account. Import
          history keeps the last 30 changes. Deletion clears active app records
          and this browser’s local settings. Copies you exported, other browsers
          and infrastructure backups may remain. Use Settings to export data or
          submit a privacy concern under Feedback.
        </p>
      </details>
      <details id="terms" open={expanded || undefined}>
        <summary>Terms of use</summary>
        <p>
          Use the planner for your own studies. Check deadlines and instructions
          in the original course system. This is an independent project. It does
          not submit work or certify attendance. Planning estimates and badges
          have no academic standing.
        </p>
        <p>
          Use only material you have permission to access. Keep credentials,
          other students’ information and restricted assessment content out of
          the app. Respect others. Harassment, impersonation and misuse of the
          service may lead to loss of access. Use block or report a safety
          concern in Settings. The pilot can change or end. Export important
          records regularly.
        </p>
      </details>
    </div>
  );
}

export function Welcome({
  proceed,
  label = "Get started",
}: {
  proceed: () => void;
  label?: string;
}) {
  return (
    <main className="intro pilot">
      <div className="cut">
        <Logo size={73} label="Lock In!" />
        <span>Student planner</span>
      </div>
      <div className="heroPilot">
        <div>
          <h1>
            Make time for
            <br />
            <em>what’s due.</em>
          </h1>
          <p>
            Bring your deadlines into one weekly plan. Split the work into daily
            goals and pull up a seat with friends when it’s time to focus.
          </p>
          <button className="primary" onClick={proceed}>
            {label}
          </button>
        </div>
        <article className="previewPlan" aria-label="Example study plan">
          <div className="cut">
            <strong>Wednesday</strong>
            <small>Example plan</small>
          </div>
          {["Proof practice", "Design project", "Reading notes"].map(
            (title, i) => (
              <div className="demoDay" key={title}>
                <time>{["10 AM", "1 PM", "3 PM"][i]}</time>
                <span>
                  <strong>{title}</strong>
                  <small>
                    {["Discrete math", "Studio", "Communications"][i]}
                  </small>
                </span>
                <b>{[25, 40, 20][i]}m</b>
              </div>
            ),
          )}
          <div className="cut">
            <small>Daily progress</small>
            <b>65 / 85 min</b>
          </div>
          <progress value={65} max={85} />
        </article>
      </div>
      <div className="introFoot">
        <span>
          <CalendarDays /> Import a calendar
        </span>
        <span>
          <BookOpen /> Adjust your workload
        </span>
        <span>
          <ShieldCheck /> Control what you share
        </span>
      </div>
      <Policies />
    </main>
  );
}
