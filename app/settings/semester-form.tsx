import {
  calendarSource,
  calendarZone,
  planningDates,
  unavailableCalendar,
  university,
  type AcademicTerm,
  type CalendarSnapshot,
} from "@/app/academic-calendar/model";
import { suggestedTerm } from "@/app/academic-calendar/presets";
import SignOut from "@/app/settings/sign-out";
import { api, deviceKey, post } from "@/app/client";
import { add, days, todayISO } from "@/app/dates";
import { type Data } from "@/app/model";
import type { SaveState } from "@/app/planner/use-planner";
import { defaultPortalTerm } from "@/app/sync/companion-contract";
import { defaultTimes } from "@/app/planner/study-plan";
import type { Viewer } from "@/app/social/use-friends";
import { Plus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

export function SettingsForm({
  data,
  save,
  state,
  revision,
  initialSetup = false,
  roomActive = false,
  timerActive = false,
  goRoom,
}: {
  data: Data;
  save: (v: Data) => void;
  state: SaveState;
  revision?: number;
  initialSetup?: boolean;
  roomActive?: boolean;
  timerActive?: boolean;
  goRoom?: () => void;
}) {
  const first = initialSetup;
  const saving = state === "saving";
  const [submitted, setSubmitted] = useState(false);
  const [rows, change] = useState(() =>
    first ? [] : data.courses.map((code, i) => ({ code, name: data.names[i] })),
  );
  const [archived, setArchived] = useState<number[]>(
    data.archivedCourses || [],
  );
  const [msg, note] = useState("");
  const [automatic, setAutomatic] = useState(data.autoCourses ?? first);
  const [resetting, setResetting] = useState(false);
  const initialZone = data.start ? data.zone : "America/Toronto";
  const zones = useMemo(
    () =>
      Array.from(
        new Set([initialZone, "UTC", ...Intl.supportedValuesOf("timeZone")]),
      ),
    [initialZone],
  );
  const [start, begin] = useState(() => data.start || todayISO(initialZone));
  const [end, finish] = useState(data.finish || add(start, 120));
  const [portalTerm, setPortalTerm] = useState(
    data.portalTerm || defaultPortalTerm(start),
  );
  const [calendar, setCalendar] =
    useState<CalendarSnapshot>(unavailableCalendar);
  const [calendarLoading, setCalendarLoading] = useState(true);
  const [useCalendar, setUseCalendar] = useState(
    data.useAcademicCalendar === true,
  );
  const termInput = useRef<HTMLInputElement>(null);
  const schoolInput = useRef<HTMLInputElement>(null);
  const [zone, setZone] = useState(initialZone);
  const touched = useRef(false);
  const selected = calendar.terms.find((t) => t.key === portalTerm);
  const applyPreset = (preset: AcademicTerm) => {
    const dates = planningDates(preset);
    setPortalTerm(preset.key);
    begin(dates.start);
    finish(dates.finish);
    if (termInput.current) termInput.current.value = preset.key;
    if (schoolInput.current) schoolInput.current.value = university;
    setZone(calendarZone);
    setUseCalendar(preset.session === "standard");
  };
  useEffect(() => {
    let active = true;
    void api("/api/academic-calendar", {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    })
      .then(async (response) => {
        if (!response.ok) throw Error("Calendar unavailable");
        const snapshot = (await response.json()) as CalendarSnapshot;
        if (!active) return;
        setCalendar(snapshot);
        const preset = suggestedTerm(snapshot.terms, todayISO(calendarZone));
        if (
          first &&
          !data.start &&
          !touched.current &&
          preset &&
          preset.session === "standard"
        ) {
          const dates = planningDates(preset);
          setPortalTerm(preset.key);
          begin(dates.start);
          finish(dates.finish);
          if (termInput.current) termInput.current.value = preset.key;
          if (schoolInput.current) schoolInput.current.value = university;
          setZone(calendarZone);
          setUseCalendar(true);
        }
      })
      .catch(() => {
        if (active) setCalendar(unavailableCalendar);
      })
      .finally(() => {
        if (active) setCalendarLoading(false);
      });
    return () => {
      active = false;
    };
  }, [first, data.start]);
  return (
    <section className="card formCard">
      <header>
        <h2>Courses & term</h2>
      </header>
      <form
        aria-busy={saving}
        onChange={() => {
          touched.current = true;
          setSubmitted(false);
        }}
        onSubmit={(e) => {
          e.preventDefault();
          touched.current = true;
          if (saving || resetting) return;
          setSubmitted(false);
          const f = new FormData(e.currentTarget),
            val = (k: string) => String(f.get(k) || "").trim();
          const courses = rows.map((r) => r.code.trim()),
            names = rows.map((r) => r.name.trim());
          if (
            !val("term") ||
            (!courses.length && !automatic) ||
            courses.some((c) => !c) ||
            new Set(courses.map((x) => x.toLowerCase())).size !== courses.length
          )
            return note(
              "Choose a term name and a different code for each course.",
            );
          if (days(start, end) < 0 || days(start, end) > 366)
            return note("Pick a term of up to one year.");
          const links: Record<string, string> = {};
          for (const line of val("links")
            .split("\n")
            .filter((v) => v.trim())) {
            const parts = line.match(/^(.+?)\s+(https?:\/\/\S+)$/i);
            if (!parts)
              return note(
                "Use one name and URL per line, like Library https://example.org.",
              );
            links[parts[1]] = parts[2];
          }
          try {
            todayISO(val("zone"));
          } catch {
            return note("Choose a valid time zone.");
          }
          const breaks = [
            ...new Set(
              val("nonTeachingDates")
                .split(/[\s,]+/)
                .filter(Boolean),
            ),
          ].sort();
          if (
            breaks.length > 100 ||
            breaks.some(
              (d) =>
                !/^\d{4}-\d{2}-\d{2}$/.test(d) ||
                !Number.isFinite(Date.parse(d)) ||
                new Date(d).toISOString().slice(0, 10) !== d ||
                d < start ||
                d > end,
            )
          )
            return note(
              "Use confirmed non-teaching dates within the term (YYYY-MM-DD).",
            );
          if (
            data.semesterId &&
            portalTerm !== data.portalTerm &&
            data.portalTerm &&
            !confirm(
              "Change the academic portal term? Previous import approvals will be cleared.",
            )
          )
            return;
          const today = todayISO(val("zone"));
          const removed = new Set(
            data.items
              .filter(
                (i) =>
                  i.schedulePattern &&
                  i.type === "Class" &&
                  i.date >= today &&
                  i.status !== "Attended" &&
                  breaks.includes(i.date),
              )
              .map((i) => i.id),
          );
          const goal = Number(val("goal"));
          const times = defaultTimes(courses.length, goal).map(
            (v, j) => (data.customTimes && data.times[j]) || v,
          );
          save({
            ...data,
            courses,
            archivedCourses: archived,
            excluded: [...new Set([...(data.excluded || []), ...archived])],
            blockedCourses: [
              ...new Set([
                ...(data.blockedCourses || []),
                ...archived.map((i) => courses[i]).filter(Boolean),
              ]),
            ],
            autoCourses: automatic,
            names,
            term: val("term"),
            portalTerm,
            useAcademicCalendar: useCalendar,
            nonTeachingDates: breaks,
            items: data.items.filter((i) => !removed.has(i.id)),
            conflicts: data.conflicts?.filter((q) => !removed.has(q.oldId)),
            school: val("school"),
            zone: val("zone"),
            start,
            finish: end,
            goal,
            times,
            links,
            daily: undefined,
          });
          note("");
          setSubmitted(true);
        }}
      >
        <fieldset disabled={saving || resetting}>
          <label>
            McMaster portal term
            <select
              value={portalTerm}
              onChange={(e) => {
                const key = e.target.value;
                setPortalTerm(key);
                const preset = calendar.terms.find((t) => t.key === key);
                if (first && !data.semesterId && preset) applyPreset(preset);
                else if (!preset) setUseCalendar(false);
              }}
            >
              {[
                ...new Set([
                  portalTerm,
                  ...calendar.terms.map((t) => t.key),
                  ...Array.from(
                    { length: 3 },
                    (_, i) => Number(start.slice(0, 4)) + i - 1,
                  ).flatMap((y) =>
                    ["Winter", "Spring/Summer", "Fall"].map((t) => y + " " + t),
                  ),
                ]),
              ].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <div>
            <small>
              <a href={calendarSource} target="_blank" rel="noreferrer">
                McMaster Registrar calendar
              </a>
              {" · "}
              {calendarLoading
                ? "Checking…"
                : calendar.verifiedAt
                  ? (calendar.status === "failed"
                      ? "Refresh failed; using last verified dates"
                      : "Last verified") +
                    " " +
                    new Date(calendar.verifiedAt).toLocaleDateString()
                  : "Not verified — enter your own planning dates."}
            </small>
            {selected && (
              <>
                <p>
                  <small>
                    Classes {selected.classes.start} – {selected.classes.end}
                    {selected.exams
                      ? "; exams through " + selected.exams.end
                      : ""}
                    .
                    {selected.session === "full-term"
                      ? " Full-term summer dates only; shorter sessions differ."
                      : ""}
                    {selected.exceptions.map(
                      (r) =>
                        " · " +
                        r.label +
                        ": " +
                        r.start +
                        (r.start === r.end ? "" : " – " + r.end),
                    )}
                  </small>
                </p>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    if (
                      (!data.semesterId && first) ||
                      confirm(
                        "Replace the planning dates with the official preset?",
                      )
                    )
                      applyPreset(selected);
                  }}
                >
                  Use official planning dates
                </button>
              </>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={useCalendar}
                disabled={!selected && !data.useAcademicCalendar}
                onChange={(e) => setUseCalendar(e.target.checked)}
              />
              Apply standard McMaster non-teaching dates to recurring Mosaic
              classes
            </label>
            <small>
              Leave off if your program or session follows a different calendar.
              One-off meetings and recorded attendance are retained.
            </small>
          </div>
          <label>
            Confirmed non-teaching dates (optional)
            <textarea
              name="nonTeachingDates"
              defaultValue={(data.nonTeachingDates || []).join("\n")}
              placeholder="YYYY-MM-DD, one per line"
            />
            <small>
              Only enter verified breaks or holidays. Mosaic weekly patterns
              skip these dates; attendance already recorded is kept.
            </small>
          </label>
          <div className="pair">
            <label>
              Term name
              <input
                required
                maxLength={60}
                name="term"
                ref={termInput}
                defaultValue={data.term || "My semester"}
                placeholder="e.g. Spring term"
              />
            </label>
            <label>
              School (optional)
              <input
                maxLength={100}
                name="school"
                ref={schoolInput}
                defaultValue={data.school}
                placeholder="Your school"
              />
            </label>
          </div>
          <div className="pair">
            <label>
              First day
              <input
                required
                type="date"
                value={start}
                onChange={(e) => {
                  const d = e.target.value;
                  begin(d);
                  if (d && first && !selected) finish(add(d, 120));
                }}
              />
            </label>
            <label>
              Last day, including exams
              <input
                required
                type="date"
                value={end}
                min={start}
                onChange={(e) => finish(e.target.value)}
              />
            </label>
          </div>
          <div className="pair">
            <label>
              Time zone
              <select
                name="zone"
                value={zone}
                onChange={(e) => setZone(e.target.value)}
              >
                {zones.map((z) => (
                  <option key={z}>{z}</option>
                ))}
              </select>
            </label>
            <label>
              Daily minutes per course
              <input
                name="goal"
                type="number"
                required
                min="5"
                max="240"
                defaultValue={data.goal}
              />
            </label>
          </div>
          <h3>Courses</h3>
          <label>
            <input
              type="checkbox"
              checked={automatic}
              onChange={(e) => setAutomatic(e.target.checked)}
            />
            Automatically add courses from university portals
          </label>
          <small>
            Choose your term, then pair the Lock In Companion extension. Course
            codes are optional when automatic discovery is enabled.
          </small>
          {first && (
            <details>
              <summary>Paste several course codes</summary>
              <label>
                One per line or separated by commas
                <textarea id="bulkSubjects" placeholder="BIO 101, ART 202" />
              </label>
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  const codes = (
                    document.getElementById(
                      "bulkSubjects",
                    ) as HTMLTextAreaElement
                  ).value
                    .split(/[,\n]/)
                    .map((x) => x.trim())
                    .filter(Boolean);
                  if (
                    !codes.length ||
                    codes.length > 16 ||
                    codes.some((c) => c.length > 40)
                  )
                    return note("Enter 1–16 codes up to 40 characters each.");
                  change(codes.map((code) => ({ code, name: "" })));
                  note("");
                }}
              >
                Use these courses
              </button>
            </details>
          )}
          {rows.map((r, j) => (
            <div key={j} className="courseInputs">
              <input
                placeholder="Code or subject"
                aria-label={"Course " + (j + 1)}
                required
                value={r.code}
                readOnly={!first && j < data.courses.length}
                maxLength={40}
                onChange={(e) =>
                  change(
                    rows.map((a, k) =>
                      j === k ? { ...a, code: e.target.value } : a,
                    ),
                  )
                }
              />
              <input
                aria-label={"Title " + (j + 1)}
                placeholder="Course title (optional)"
                maxLength={100}
                value={r.name}
                onChange={(e) =>
                  change(
                    rows.map((a, k) =>
                      j === k ? { ...a, name: e.target.value } : a,
                    ),
                  )
                }
              />
              {!first && j < data.courses.length && (
                <button
                  type="button"
                  className="ghost"
                  disabled={archived.includes(j)}
                  onClick={() => {
                    const items = data.items.filter((i) => i.c === j).length;
                    const attended = data.items.filter(
                      (i) => i.c === j && i.status === "Attended",
                    ).length;
                    const minutes = Object.entries(data.logs)
                      .filter(([key]) => Number(key.slice(11)) === j)
                      .reduce((sum, [, log]) => sum + log.mins, 0);
                    if (
                      confirm(
                        "Archive " +
                          r.code +
                          "? " +
                          items +
                          " records, " +
                          (minutes / 60).toFixed(1) +
                          " study hours and " +
                          attended +
                          " attended classes stay with this course. New imports and daily study goals stop. Add a separate row for the replacement.",
                      )
                    )
                      setArchived((old) => [...old, j]);
                  }}
                >
                  {archived.includes(j) ? "Archived" : "Archive"}
                </button>
              )}
              {j >= data.courses.length && (
                <button
                  type="button"
                  className="icon"
                  aria-label="Remove new course"
                  onClick={() => change(rows.filter((_, k) => j !== k))}
                >
                  <X size={18} />
                </button>
              )}
            </div>
          ))}
          {rows.length < 16 && (
            <button
              type="button"
              className="text"
              onClick={() => change([...rows, { code: "", name: "" }])}
            >
              <Plus size={16} />
              Add course
            </button>
          )}
          {!first && (
            <small>
              Course titles can change. Archive a saved course and add a new row
              for a different subject; past work and study history stay with the
              original.
            </small>
          )}
          <details>
            <summary>Quick links</summary>
            <label>
              One name and URL per line
              <textarea
                name="links"
                placeholder="Library https://example.org"
                defaultValue={Object.entries(data.links)
                  .map(([n, u]) => n + " " + u)
                  .join("\n")}
              />
            </label>
          </details>
          <button className="primary">
            {saving
              ? "Saving…"
              : first
                ? "Save term & continue"
                : "Save planner settings"}
          </button>
          {!first && (
            <button
              type="button"
              className="ghost dangerLink"
              disabled={
                resetting ||
                state !== "ready" ||
                !data.semesterId ||
                !revision ||
                roomActive ||
                timerActive
              }
              onClick={async (e) => {
                const form = e.currentTarget.form;
                if (
                  !form ||
                  !confirm(
                    "Clear all courses, coursework, timetable and course-specific study history for this planner? Your previous semester is backed up in your account export. Profile, friends and groups stay intact.",
                  )
                )
                  return;
                const f = new FormData(form);
                setResetting(true);
                try {
                  await post("semester", {
                    action: "reset",
                    confirm: "RESET",
                    semesterId: data.semesterId,
                    revision,
                    portalTerm,
                    useAcademicCalendar: useCalendar,
                    term: String(f.get("term") || "").trim(),
                    school: String(f.get("school") || ""),
                    zone: String(f.get("zone") || ""),
                    start,
                    finish: end,
                  });
                  try {
                    localStorage.removeItem(deviceKey("pins"));
                  } catch {}
                  location.reload();
                } catch (err) {
                  note(
                    err instanceof Error
                      ? err.message
                      : "Could not reset planner.",
                  );
                  setResetting(false);
                }
              }}
            >
              Clear courses & start fresh
            </button>
          )}
        </fieldset>
        {roomActive && (
          <p>
            Finish or discard your table session before resetting.{" "}
            <button type="button" className="text" onClick={goRoom}>
              Return to table
            </button>
          </p>
        )}
        {timerActive && <p>Finish your solo timer before resetting.</p>}
        {msg && <p role="status">{msg}</p>}
        {submitted && state === "ready" && (
          <p role="status">Planner updated.</p>
        )}
      </form>
    </section>
  );
}

export function Account({ viewer }: { viewer: Viewer }) {
  return (
    <section className="card">
      <header>
        <h2>@{viewer.handle}</h2>
        <SignOut />
      </header>
    </section>
  );
}
