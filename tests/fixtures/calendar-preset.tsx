import { createRoot } from "react-dom/client";
import { SettingsForm } from "@/app/settings/semester-form";
import { empty, type Data } from "@/app/model";
import { todayISO } from "@/app/dates";
import type { CalendarSnapshot } from "@/app/academic-calendar/model";

const result = document.getElementById("result")!;
const root = document.getElementById("root")!;
const year = Number(todayISO("America/Toronto").slice(0, 4)) + 1;
const start = year + "-01-04",
  finish = year + "-04-22",
  key = year + " Winter";
const snapshot: CalendarSnapshot = {
  revision: 1,
  verifiedAt: new Date().toISOString(),
  attemptedAt: new Date().toISOString(),
  status: "verified",
  terms: [
    {
      key,
      academicYear: year - 1 + "-" + year,
      session: "standard",
      classes: { start, end: year + "-04-07" },
      exams: { start: year + "-04-09", end: finish },
      exceptions: [
        {
          label: "Midterm recess",
          start: year + "-02-15",
          end: year + "-02-21",
        },
      ],
    },
  ],
};
let saved: Data | undefined;
let resolveFetch: (value: Response) => void = () => {};
window.fetch = async () =>
  new Promise<Response>((resolve) => {
    resolveFetch = resolve;
  });
const component = createRoot(root);
const pause = () => new Promise<void>((r) => setTimeout(r, 20));
async function until(fn: () => unknown) {
  for (let i = 0; i < 80; i++) {
    if (fn()) return;
    await pause();
  }
  throw Error("Timed out");
}
function check(condition: unknown, message: string) {
  if (!condition) throw Error(message);
}
const dateFields = () => [
  ...root.querySelectorAll<HTMLInputElement>('input[type="date"]'),
];
const term = () => root.querySelector<HTMLInputElement>('input[name="term"]')!;
function render(data: Data, id: string, initialSetup = true) {
  component.render(
    <SettingsForm
      key={id}
      data={data}
      state="ready"
      save={(v) => {
        saved = v;
      }}
      initialSetup={initialSetup}
    />,
  );
}
async function run() {
  render(empty, "fresh");
  await until(() => term());
  await pause();
  resolveFetch(new Response(JSON.stringify(snapshot)));
  await until(() => dateFields()[0]?.value === start);
  check(dateFields()[1].value === finish, "Official exam end not populated");
  check(term().value === key, "Term name not populated");
  check(
    root.querySelector<HTMLSelectElement>('select[name="zone"]')?.value ===
      "America/Toronto",
    "Wrong planner zone",
  );
  term().form!.requestSubmit();
  await until(() => saved);
  check(
    saved?.portalTerm === key &&
      saved?.start === start &&
      saved?.finish === finish &&
      saved?.useAcademicCalendar,
    "Preset not submitted",
  );
  check(saved?.courses.length === 0, "Preset unexpectedly creates courses");

  const data = {
    ...saved!,
    start: year + "-01-10",
    finish: year + "-04-26",
    semesterId: "saved",
    useAcademicCalendar: false,
  };
  render(data, "existing", false);
  await until(() => dateFields()[0]?.value === data.start);
  await pause();
  resolveFetch(new Response(JSON.stringify(snapshot)));
  await until(() => root.textContent?.includes("Last verified"));
  check(
    dateFields()[0].value === data.start &&
      dateFields()[1].value === data.finish,
    "Existing customized dates overwritten",
  );
  saved = undefined;
  term().form!.requestSubmit();
  await until(() => saved);
  check(
    (saved as Data | undefined)?.portalTerm === key &&
      !(saved as Data | undefined)?.useAcademicCalendar,
    "Existing preference overwritten",
  );

  render(empty, "manual");
  await until(() => term()?.value === "My semester");
  await pause();
  resolveFetch(new Response("{}", { status: 503 }));
  await until(() => root.textContent?.includes("Not verified"));
  term().value = "Manual fallback";
  saved = undefined;
  term().form!.requestSubmit();
  await until(() => saved);
  check(
    (saved as Data | undefined)?.term === "Manual fallback",
    "Manual fallback blocked",
  );
  result.textContent = "PASS";
}
void run().catch((error) => {
  result.textContent = "FAIL: " + error.message;
});
