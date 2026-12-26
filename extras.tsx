import { api } from "./client";
("use client");
import { useEffect, useRef, useState } from "react";
import { Streak, StreakScale } from "./study-profile";
import { AccuracyTest, useLocationReading } from "./location-check";
import {
  Check,
  MapPin,
  Plus,
  Bell,
  ChevronRight,
  RefreshCw,
  Copy,
  Upload,
  CalendarDays,
  ShieldCheck,
  BookOpen,
  Star,
} from "lucide-react";
import {
  add,
  clock,
  fmt,
  stats,
  marks,
  inClass,
  locKey,
  slots,
  todayISO,
  localTime,
  weekStart,
  type Item,
  type Data,
  type Question,
} from "./model";
import { parseImportantDates, type ChildsCheck } from "./childsmath";
import { parseCalendar, parseLines, extractFile, merge } from "./imports";
type Props = { data: Data; save: (d: Data) => void };
export function Wins({
  data,
  today,
  full = false,
}: {
  data: Data;
  today: string;
  full?: boolean;
}) {
  const { xp, streak, activity } = stats(data, today);
  if (!full)
    return (
      <div className="wins">
        <Streak days={streak} compact />
        <span>
          <Star size={16} />
          {xp} XP
        </span>
      </div>
    );
  const dates = Array.from({ length: 91 }, (_, j) =>
    add(weekStart(today), j - 84),
  );
  return (
    <section className="card">
      <header>
        <h2>Consistency</h2>
        <Wins data={data} today={today} />
      </header>
      <p>
        Level {1 + Math.floor(xp / 100)} · {100 - (xp % 100)} XP to the next
        level
      </p>
      <div className="meter level">
        <div style={{ width: (xp % 100) + "%" }} />
      </div>
      <StreakScale days={streak} />
      <div className="heat">
        {dates.map((d) => (
          <span
            key={d}
            title={fmt(d) + " · " + (activity[d] ? "Active" : "No activity")}
            aria-label={fmt(d)}
            style={{
              background:
                d > today
                  ? "transparent"
                  : !activity[d]
                    ? "#493d45"
                    : activity[d] < 60
                      ? "#995174"
                      : activity[d] < 180
                        ? "#ed629f"
                        : "#ffacd1",
            }}
          />
        ))}
      </div>
      <small>
        {fmt(dates[0])} – {fmt(dates[90])} · Brighter squares mean more
        activity.
      </small>
      <details>
        <summary>How rewards work</summary>
        <p>
          Study or attend a class to keep your streak. Earn 1 XP per 5 minutes,
          up to 12 per course each day, plus 3 for reviewing. Check in for 15
          XP. Start an assignment for 5 XP and finish it for 20 more.
        </p>
      </details>
    </section>
  );
}
export function Grades({
  data,
  open,
  create,
}: {
  data: Data;
  open: (i: Item) => void;
  create: (c: number) => void;
}) {
  const { courses } = data;
  const [target, set] = useState(85);
  const results = courses.map((n, c) => marks(data.items, c)),
    graded = results.filter((m) => m.avg !== null && m.planned <= 100);
  return (
    <>
      <section className="card">
        <header>
          <div>
            <small>Term average</small>
            <h1>
              {graded.length
                ? (
                    graded.reduce((a, m) => a + m.avg!, 0) / graded.length
                  ).toFixed(2)
                : "—"}{" "}
              %
            </h1>
          </div>
          <label>
            Target %
            <input
              type="number"
              min="0"
              max="100"
              value={target}
              onChange={(e) => set(Math.min(100, Math.max(0, +e.target.value)))}
            />
          </label>
        </header>
        <p>
          Based on graded work in {graded.length} of {courses.length}{" "}
          equal-credit courses. Your estimate changes as marks arrive.
        </p>
        <small>
          Enter each weight once. If every assignment is graded separately,
          leave the overall assignment category unweighted.
        </small>
      </section>
      <div className="grid equal">
        {results.map((m, c) => (
          <section key={c} className="card">
            <header>
              <h2>{courses[c]}</h2>
              <button className="text" onClick={() => create(c)}>
                + Assessment
              </button>
            </header>
            <h2>{m.avg === null ? "No marks yet" : m.avg.toFixed(1) + "%"}</h2>
            <p className={m.planned > 100 ? "danger" : ""}>
              {m.weight}% graded · {m.planned}% entered
            </p>
            <small>
              {m.planned > 100
                ? "Weights exceed 100%. Check duplicate entries."
                : m.weight === 100
                  ? m.earned >= target
                    ? "Target reached"
                    : "Below target"
                  : target - m.earned > 100 - m.weight
                    ? "Target outside the remaining weight."
                    : Math.max(
                        0,
                        ((target - m.earned) * 100) / (100 - m.weight),
                      ).toFixed(1) +
                      "% needed on remaining work for " +
                      target +
                      "%."}
            </small>
            {m.list.map((i) => (
              <button className="entry full" key={i.id} onClick={() => open(i)}>
                <span>
                  {i.title}
                  <small>{i.weight}% of course</small>
                </span>
                <strong>
                  {i.score !== undefined && i.score !== ""
                    ? i.score + "%"
                    : "Add mark"}
                </strong>
              </button>
            ))}
          </section>
        ))}
      </div>
    </>
  );
}
async function post(url: string, body: unknown) {
  const res = await api("/api/" + url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const reply = (await res.json()) as any;
  if (!res.ok)
    throw Error(reply?.message || "Could not save. Please try again.");
  return reply;
}
export function CheckIn({
  data,
  read,
  auto,
  ready,
}: {
  data: Data;
  read: () => void;
  auto: boolean;
  ready: boolean;
}) {
  const { courses } = data;
  const [time, tick] = useState(localTime(data.zone)),
    [working, busy] = useState(false),
    [message, set] = useState(""),
    last = useRef(0);
  const current = data.items.find(
    (i) => inClass(i, todayISO(data.zone), time) && i.status !== "Attended",
  );
  const { measure, display } = useLocationReading(current?.id);
  const pinned = current && data.rooms?.includes(locKey(current));
  async function locate() {
    if (
      !current ||
      !ready ||
      working ||
      !inClass(current, todayISO(data.zone), localTime(data.zone)) ||
      document.hidden
    )
      return;
    busy(true);
    set("");
    last.current = Date.now();
    try {
      const fix = await measure();
      if (
        document.hidden ||
        !inClass(current, todayISO(data.zone), localTime(data.zone))
      )
        return;
      const result = await post("location", {
        item: current.id,
        action: pinned ? "attend" : "pin",
        point: fix,
      });
      set(result.message);
      read();
    } catch (e) {
      set((e as Error).message || "Allow precise location, then try again.");
    } finally {
      busy(false);
    }
  }
  useEffect(() => {
    const id = setInterval(() => {
      tick(localTime(data.zone));
      if (auto && pinned && Date.now() - last.current > 60000) locate();
    }, 12000);
    return () => clearInterval(id);
  });
  useEffect(() => {
    set("");
    last.current = 0;
  }, [current?.id]);
  if (!current) return null;
  return (
    <section className="card checkin">
      <header>
        <h2>
          <MapPin size={18} /> {courses[current.c]} · {current.title}
        </h2>
        <strong>In session</strong>
      </header>
      <p>
        {current.room || "Classroom"} · {clock(current.time)} –{" "}
        {clock(current.end || "")}
      </p>
      <small>
        {pinned
          ? "Check-in requires a fresh location within 40 metres."
          : "Stand in the classroom and save its location once. Only the room centre is stored."}
      </small>
      <div className="actions">
        <button
          className="primary"
          disabled={working || !ready}
          onClick={locate}
        >
          {pinned ? "Check location & attend" : "Save classroom location"}
        </button>
      </div>
      {display}
      <p role="status">{message}</p>
    </section>
  );
}
export function Privacy({
  data,
  read,
  auto,
  toggle,
}: {
  data: Data;
  read: () => void;
  auto: boolean;
  toggle: () => void;
}) {
  const { courses } = data;
  const [message, set] = useState(""),
    [enabled, on] = useState(false);
  useEffect(() => {
    if ("serviceWorker" in navigator)
      navigator.serviceWorker
        .getRegistration()
        .then((r) => r?.pushManager?.getSubscription())
        .then((s) => on(!!s))
        .catch(() => {});
  }, []);
  async function notifications(test = false) {
    try {
      if (
        !(
          "Notification" in window &&
          "serviceWorker" in navigator &&
          "PushManager" in window
        )
      )
        throw Error(
          "Web Push is unavailable here. On iPhone, add Lock In to your Home Screen, then open it there.",
        );
      if (test) {
        const r = await post("push", { test: true });
        set(
          r.sent
            ? "Test notification sent."
            : "No device reached. Check permission and reconnect.",
        );
        return;
      }
      if (!enabled && (await Notification.requestPermission()) !== "granted")
        throw Error("Allow notifications in browser settings.");
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const key = ((await (await api("/api/push")).json()) as any).key;
      const sub =
        (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key,
        }));
      await post("push", { sub, remove: enabled });
      if (enabled) await sub.unsubscribe();
      on(!enabled);
      set(
        enabled
          ? "Notifications off."
          : "Device connected. Use Send test to verify delivery.",
      );
    } catch (e) {
      set((e as Error).message);
    }
  }
  return (
    <>
      <section className="card">
        <header style={{ flexWrap: "wrap" }}>
          <h2>Attendance</h2>
        </header>
        <p className="hint">
          During class, save a classroom pin once for that series. Check-ins
          require a location fix accurate to 40 m or better and within 40 m of
          the pin. Indoor GPS can be unreliable. An unverified class stays
          unconfirmed.
        </p>
        <AccuracyTest />
        <label className="checkline">
          <input type="checkbox" checked={auto} onChange={toggle} />
          Automatic check-in on this device
        </label>
        <small>
          Only while this page is visible during class. Your room pin and
          attendance time are saved. Live fixes are discarded after comparison.
          This is a personal log.
        </small>
        {(data.rooms || []).map((room) => {
          const i = data.items.find((x) => locKey(x) === room);
          return (
            <div className="entry full" key={room}>
              {i
                ? courses[i.c] + " · " + i.title + " · " + i.room
                : "Saved room"}
              <button
                className="text"
                onClick={async () => {
                  await post("location", { action: "forget", room });
                  read();
                }}
              >
                Forget pin
              </button>
            </div>
          );
        })}
      </section>
      <section className="card">
        <h2>Notifications</h2>
        <p className="hint">
          Opt in for class and deadline summaries. Scheduled delivery needs an
          external task that calls send_daily_brief. On iPhone, open this site
          from your Home Screen.
        </p>
        <div className="actions">
          <button className="primary" onClick={() => notifications()}>
            <Bell size={17} />
            {enabled ? "Disconnect device" : "Enable push"}
          </button>
          {enabled && (
            <button className="ghost" onClick={() => notifications(true)}>
              Send test
            </button>
          )}
        </div>
        <small role="status">{message}</small>
      </section>
    </>
  );
}
export function ChildsPanel({ read }: { read: () => void }) {
  const [result, set] = useState<ChildsCheck | null>(),
    [error, fail] = useState(false);
  const [busy, wait] = useState(false);
  async function reload() {
    wait(true);
    try {
      const res = await api("/api/childsmath", { cache: "no-store" });
      if (!res.ok) throw Error();
      set((await res.json()) as ChildsCheck | null);
      fail(false);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    reload();
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, []);
  const when = (s: string) =>
    new Date(s).toLocaleString("en-CA", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  const title = error
    ? "Status unavailable"
    : result === undefined
      ? "Checking status…"
      : !result
        ? "No check recorded"
        : {
            sign_in: "MacID sign-in needed",
            no_courses: "No matching configured courses",
            checked: "Course check complete",
            partial: "Some information needs review",
            unavailable: "Portal check unavailable",
          }[result.outcome];
  return (
    <section className="card cm-panel">
      <header>
        <h2>ChildsMath</h2>
        <button
          className="text"
          disabled={busy}
          onClick={() => {
            read();
            reload();
          }}
        >
          <RefreshCw size={15} /> Refresh status
        </button>
      </header>
      <div className="cm-check" role="status">
        <strong>{title}</strong>
        {result && !error && (
          <>
            <small>
              Last attempt {when(result.at)}
              {result.lastComplete &&
                result.lastComplete !== result.at &&
                " · Last complete check " + when(result.lastComplete) + ""}
            </small>
            {!!result.courses.length && <div>{result.courses.join(" · ")}</div>}
            {["checked", "partial"].includes(result.outcome) && (
              <div>
                {result.added} added · {result.updated} updated ·{" "}
                {result.skipped} rejected
              </div>
            )}
          </>
        )}
      </div>
      <p className="hint">
        A connected agent with browser access can check Important Dates,
        assignments and course links. Only your configured courses qualify.
        Deadlines appear in Upcoming.
      </p>
      <p className="hint">
        Connect a compatible client in Settings first. A cloud browser needs its
        own sign-in.
      </p>
      <Prompt value="Check ChildsMath now for my private Lock In planner. Open https://www.childsmath.ca/childsa/forms/main_login.php in the cloud browser and let me sign in if needed. Read only configured courses listed by read_planner. Check Important Dates, assignments, announcements and material links. Use sync_childsmath once with confirmed dates, stable IDs and the actual check outcome, then verify through read_planner. Skip grades, assessment attempts and unconfirmed dates." />
      <details>
        <summary>Import dates manually</summary>
        <p>
          Open{" "}
          <a
            target="_blank"
            rel="noreferrer"
            href="https://www.childsmath.ca/childsa/forms/main_login.php"
          >
            ChildsMath
          </a>
          , copy the Important Dates table with column headings, then choose
          ChildsMath and the correct course under Import coursework. Review the
          matches before saving.
        </p>
      </details>
    </section>
  );
}
export function Importer({
  data,
  save,
}: {
  data: Data;
  save: (v: Data) => void;
}) {
  const { courses } = data;
  const [source, choose] = useState("Coursework"),
    [course, which] = useState(0),
    [text, set] = useState(""),
    [rows, list] = useState<Item[]>([]),
    [message, say] = useState(""),
    [replace, toggle] = useState(false);
  async function scan(raw: string) {
    try {
      say("Reading…");
      const result = /BEGIN:VCALENDAR/.test(raw)
        ? await parseCalendar(raw, source, course, data)
        : source === "ChildsMath"
          ? parseImportantDates(raw, course, data)
          : parseLines(raw, source, course, data);
      list(result);
      toggle(false);
      say(
        result.length
          ? result.length +
              " matches. Check the course, date and weight before importing."
          : "No matching lines. Use dates like Jan 18 or YYYY-MM-DD and one event per line. Scanned PDFs need pasted text.",
      );
    } catch (e) {
      say("Could not read this file. Try pasting text.");
      list([]);
    }
  }
  function apply() {
    const base = replace
      ? {
          ...data,
          items: data.items.filter(
            (i) =>
              i.type !== "Class" ||
              i.status === "Attended" ||
              !i.imported ||
              i.source !== source ||
              !rows.some((x) => x.c === i.c && x.type === "Class"),
          ),
        }
      : data;
    const result = merge(base, rows, true);
    save({ ...result.data, sync: new Date().toISOString() });
    say(
      result.added +
        " added · " +
        result.updated +
        " updated. Dated coursework appears in Upcoming.",
    );
    list([]);
    set("");
    toggle(false);
  }
  return (
    <>
      <section className="card">
        <header>
          <h2>Import coursework</h2>
          <Upload size={19} />
        </header>
        <p>
          Choose the source, then drop in a calendar export, a text-based
          syllabus PDF or copied deadlines. Review the matches before saving.
        </p>
        <div className="pair field">
          <label>
            Source
            <select
              value={source}
              onChange={(e) => {
                choose(e.target.value);
                list([]);
              }}
            >
              {[
                "Coursework",
                "Timetable",
                "Avenue",
                "Mosaic",
                "SimpleSyllabus",
                "ChildsMath",
              ].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Default course
            <select
              value={course}
              onChange={(e) => {
                which(+e.target.value);
                list([]);
              }}
            >
              {courses.map((s, c) => (
                <option key={s} value={c}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </div>
        <input
          aria-label="Choose file"
          type="file"
          accept=".pdf,.txt,.ics,.csv"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            say("Extracting text…");
            try {
              const raw = await extractFile(f);
              set(raw);
              await scan(raw);
            } catch {
              say("Unable to extract text. Paste course information below.");
            }
            e.target.value = "";
          }}
        />
        <textarea
          rows={4}
          aria-label="Paste deadlines"
          placeholder={
            source === "ChildsMath"
              ? "Assignment\tRelease Date\tDue Date\nAssignment 1\tJan 10\tJan 18 11:59 PM"
              : "Assignment 1 due January 18 11:59 PM 10%\nMidterm February 25 20%"
          }
          value={text}
          onChange={(e) => {
            set(e.target.value);
            list([]);
          }}
        />
        <div className="actions">
          <button
            className="primary"
            disabled={!text}
            onClick={() => scan(text)}
          >
            Find items
          </button>
          <small>Files are parsed in your browser.</small>
        </div>
        <p className="hint" role="status">
          {message}
        </p>
        {rows.length > 0 && (
          <>
            <div className="results">
              {rows.map((i) => (
                <div key={i.id} className="entry full">
                  <span>
                    <strong>{i.title}</strong>
                    <small>
                      {courses[i.c]} · {i.type} {i.weight && i.weight + "%"}{" "}
                      {i.date} {clock(i.time)} {i.room}
                      {i.source === "ChildsMath" &&
                        i.sourceKey &&
                        " · Released " + i.assigned}
                    </small>
                  </span>
                  <button
                    className="text"
                    onClick={() => list(rows.filter((x) => x !== i))}
                  >
                    Exclude
                  </button>
                </div>
              ))}
            </div>
            {["Mosaic", "Timetable"].includes(source) &&
              rows.some((i) => i.type === "Class") && (
                <label className="checkline">
                  <input
                    type="checkbox"
                    checked={replace}
                    onChange={(e) => toggle(e.target.checked)}
                  />
                  Replace classes imported from this source for the selected
                  courses. Attended classes are kept.
                </label>
              )}
            <button className="primary" onClick={apply}>
              Import {rows.length} items
            </button>
          </>
        )}
      </section>
      <section className="card">
        <h2>Optional agent updates</h2>
        <p className="hint">
          {data.sync
            ? "Last import: " + new Date(data.sync).toLocaleString("en-CA", {})
            : "No coursework imports yet."}
        </p>
        <p className="hint">
          Connect a compatible MCP client in Settings. Give it access to your
          course sources separately, then use the request below. Imported
          deadlines appear in Upcoming.
        </p>
        <Prompt
          value={
            "Read my Lock In planner for " +
            data.term +
            " using read_planner. Use my connected course sources, including Chat2L if available. Sync verified upcoming deadlines, releases, tests and links separately for " +
            courses.join(", ") +
            " via sync_course. Use stable source IDs, " +
            data.zone +
            " time, and skip other terms and uncertain dates. Read back changes."
          }
        />
      </section>
    </>
  );
}
function Prompt({ value }: { value: string }) {
  const [label, set] = useState("Copy ChatGPT request");
  return (
    <div className="actions">
      <button
        className="ghost"
        onClick={() =>
          navigator.clipboard
            .writeText(value)
            .then(() => set("Copied"))
            .catch(() => set("Select the request below"))
        }
      >
        <Copy size={16} />
        {label}
      </button>
      <a href="https://chatgpt.com/" target="_blank" rel="noreferrer">
        Open ChatGPT
      </a>
      {label.startsWith("Select") && <textarea readOnly value={value} />}
    </div>
  );
}
export function Practice({ data, save }: Props) {
  const { courses } = data;
  const [c, which] = useState(0),
    [test, start] = useState<Question[]>([]),
    [answers, answer] = useState<number[]>([]),
    [done, finish] = useState(false);
  const custom = data.practice?.filter((q) => q.c === c) || [];
  const score = answers.filter((x, i) => x === test[i].correct).length;
  function begin() {
    const pool = custom;
    start(
      [...pool]
        .sort(() => Math.random() - 0.5)
        .slice(0, 10)
        .map((q) => {
          const opts = q.options
            .map((text, n) => ({ text, n }))
            .sort(() => Math.random() - 0.5);
          return {
            ...q,
            options: opts.map((o) => o.text),
            correct: opts.findIndex((o) => o.n === q.correct),
          };
        }),
    );
    answer([]);
    finish(false);
  }
  const complete = test.every((q, j) => answers[j] !== undefined);
  return (
    <>
      <section className="card">
        <header>
          <h2>Practice exam</h2>
          <BookOpen size={21} />
        </header>
        <select
          aria-label="Practice course"
          value={c}
          onChange={(e) => {
            which(+e.target.value);
            start([]);
            finish(false);
          }}
        >
          {courses.map((s, j) => (
            <option key={s} value={j}>
              {s}
            </option>
          ))}
        </select>
        <p className="hint">
          {custom.length
            ? custom.length + " questions ready."
            : "Add questions below or generate a practice set from your materials."}
        </p>
        <div className="actions">
          <button className="primary" disabled={!custom.length} onClick={begin}>
            {test.length ? "New attempt" : "Start practice"}
          </button>
          {done && (
            <strong>
              {score} / {test.length} correct
            </strong>
          )}
        </div>
        {test.map((q, j) => (
          <div className="question" key={j}>
            <strong>
              {j + 1}. {q.q}
            </strong>
            {q.options.map((s, n) => (
              <button
                key={n}
                disabled={done}
                className={
                  (answers[j] === n ? "chosen " : "") +
                  (done && n === q.correct ? "right" : "")
                }
                onClick={() => {
                  const next = answers.slice();
                  next[j] = n;
                  answer(next);
                }}
              >
                {String.fromCharCode(65 + n)}. {s}
                {done && n === q.correct && " ✓"}
              </button>
            ))}
            {done && <p>{q.why}</p>}
          </div>
        ))}
        {!!test.length && !done && (
          <button
            className="primary"
            disabled={!complete}
            onClick={() => {
              finish(true);
              save({
                ...data,
                attempts: [
                  ...(data.attempts || []),
                  {
                    c,
                    day: todayISO(data.zone),
                    total: test.length,
                    right: score,
                  },
                ],
              });
            }}
          >
            Grade my answers
          </button>
        )}
        {done && (
          <h2>
            Score · {score} / {test.length}
          </h2>
        )}
      </section>
      <section className="card">
        <h2>Add a practice question</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const val = (k: string) => String(f.get(k) || "").trim();
            if (!val("q") || !val("right") || !val("wrong")) return;
            save({
              ...data,
              practice: [
                ...(data.practice || []),
                {
                  c,
                  q: val("q"),
                  options: [val("right"), val("wrong")],
                  correct: 0,
                  why: val("why"),
                },
              ],
            });
            e.currentTarget.reset();
          }}
        >
          <label>
            Question
            <input name="q" required />
          </label>
          <div className="pair">
            <label>
              Correct answer
              <input name="right" required />
            </label>
            <label>
              Alternative
              <input name="wrong" required />
            </label>
          </div>
          <label>
            Explanation
            <input name="why" />
          </label>
          <button className="primary">Add to {courses[c]}</button>
        </form>
      </section>
      <section className="card">
        <h2>Generate from course materials</h2>
        <p className="hint">
          Use this request with a connected MCP client that can access your
          materials. Reopen Practice when the questions are saved.
        </p>
        <Prompt
          value={
            "Read my " +
            data.term +
            " " +
            courses[c] +
            " materials with my connected course sources. Generate 10 original exam-style multiple choice questions with explanations based on the topics I have covered. Save them with the Lock In save_practice_exam tool. If the material is unavailable, ask me for my notes."
          }
        />
      </section>
      <section className="card">
        <h2>Past attempts</h2>
        {data.attempts?.length ? (
          [...data.attempts].reverse().map((a, j) => (
            <div key={j} className="entry full">
              <span>
                {courses[a.c]} · {fmt(a.day)}
              </span>
              {a.right} / {a.total}
            </div>
          ))
        ) : (
          <p className="hint">Your results will appear here.</p>
        )}
      </section>
    </>
  );
}

export function Feeds({ read }: { read: () => void }) {
  const [list, set] = useState<
      { source: string; checked: number; count: number }[]
    >([]),
    [msg, tell] = useState(""),
    [link, input] = useState(""),
    [source, pick] = useState("Avenue"),
    [busy, wait] = useState(false);
  useEffect(() => {
    api("/api/feeds")
      .then((r) => r.json())
      .then((r) => {
        if (Array.isArray(r)) set(r);
      })
      .catch(() => tell("Unable to load subscriptions."));
  }, []);
  async function send(source: string, action: string) {
    wait(true);
    tell("Checking…");
    try {
      const out = await post("feeds", {
        source,
        action,
        url: action === "connect" ? link : undefined,
      });
      if (action === "remove") {
        set(out);
        tell("Disconnected. Previously imported events are retained.");
      } else {
        set(out.links);
        tell(
          out.result.count +
            " matching upcoming events. " +
            out.result.added +
            " added, " +
            out.result.updated +
            " updated.",
        );
        input("");
        read();
      }
    } catch (e) {
      tell((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="card">
      <header>
        <h2>Calendar subscriptions</h2>
        <RefreshCw size={18} />
      </header>
      <p className="hint">
        If available, connect a private Avenue calendar feed or a dedicated
        Mosaic timetable calendar published from Outlook. Use a subscription
        link, never a password. Only events identifying a supported course are
        matched. Check cancellations separately.
      </p>
      {list.map((x) => (
        <div className="entry full" key={x.source}>
          <span>
            <strong>{x.source}</strong>
            <small>
              {x.count} matches · Checked {new Date(x.checked).toLocaleString()}
            </small>
          </span>
          <button
            disabled={busy}
            className="text"
            onClick={() => send(x.source, "refresh")}
          >
            Refresh
          </button>
          <button
            disabled={busy}
            className="text"
            onClick={() => send(x.source, "remove")}
          >
            Remove
          </button>
        </div>
      ))}
      <details>
        <summary>Add or change subscription</summary>
        <div className="pair field">
          <select
            aria-label="Subscription type"
            value={source}
            onChange={(e) => {
              pick(e.target.value);
              input("");
            }}
          >
            <option>Avenue</option>
            <option value="Mosaic">Mosaic via Outlook</option>
          </select>
          <input
            aria-label="Calendar subscription URL"
            value={link}
            onChange={(e) => input(e.target.value)}
            type="password"
            autoComplete="off"
            placeholder="https://…"
          />
        </div>
        <small>
          The private URL is stored on the server until you remove it. Feeds
          refresh on opening the planner, at most once per hour. Use only a
          calendar you control.
        </small>
        <div className="actions">
          <button
            className="primary"
            disabled={busy || !link.trim()}
            onClick={() => send(source, "connect")}
          >
            Connect calendar
          </button>
        </div>
      </details>
      <p role="status">{msg}</p>
    </section>
  );
}
