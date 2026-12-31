import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { migrate } from "drizzle-orm/libsql/migrator";
import { getClient, getDb } from "@/db";
import { parsePage } from "../extension/parser.js";
import { ingestCompanion } from "@/app/sync/companion";
import { parseRegistrar } from "@/app/academic-calendar/registrar";
import { readCalendar, refreshCalendar } from "@/app/academic-calendar/store";
import {
  effectiveNonTeachingDates,
  reconcileAcademicCalendar,
} from "@/app/academic-calendar/integration";
import {
  planningDates,
  type CalendarSnapshot,
} from "@/app/academic-calendar/model";
import { suggestedTerm } from "@/app/academic-calendar/presets";
import { empty, newItem, type Data } from "@/app/model";
import { semester } from "./semester";
import {
  assertScope,
  configSignature,
  portalStart,
} from "@/app/sync/companion-contract";
import {
  load,
  loadPlanner,
  readRevision,
  resetSemester,
  write,
} from "@/app/server/store";
import { createDelta, applyDelta } from "@/app/planner/delta";
import { GET as cron } from "@/app/api/cron/academic-calendar/route";

const html = readFileSync("tests/fixtures/registrar-calendar.html", "utf8");
const terms = parseRegistrar(html);
const spring = terms.find((t) => t.key === "2027 Spring/Summer")!;
const winter = terms.find((t) => t.key === "2027 Winter")!;
const verified = (revision = 1): CalendarSnapshot => ({
  revision,
  terms,
  status: "verified",
  verifiedAt: "2026-12-31T12:00:00Z",
  attemptedAt: "2026-12-31T12:00:00Z",
});
const changedHtml = html.replace(
  "Monday, February 15 to Sunday, February 21",
  "Monday, February 22 to Sunday, February 28",
);
const nextCalendar: CalendarSnapshot = {
  ...verified(2),
  terms: parseRegistrar(changedHtml),
};
function classItem(
  id: string,
  date: string,
  overrides: Partial<ReturnType<typeof newItem>> &
    Partial<Data["items"][number]> = {},
) {
  return {
    ...newItem("Class", 0, date),
    id,
    title: id,
    source: "Mosaic",
    date,
    time: "09:00",
    end: "10:00",
    schedulePattern: true,
    providerRecordId: id,
    ...overrides,
  };
}
const opts = (): Data => ({
  ...semester(),
  portalTerm: "2027 Winter",
  useAcademicCalendar: true,
  items: [
    classItem("hidden", "2027-02-16"),
    classItem("attended", "2027-02-17", { status: "Attended" }),
    classItem("explicit", "2027-02-17", { schedulePattern: false }),
    classItem("manual", "2027-02-18", { calendarException: true }),
    classItem("note", "2027-02-19", { notes: "Instructor confirmed meeting" }),
    classItem("other", "2027-02-23"),
    classItem("historical", "2027-01-04"),
  ],
  nonTeachingDates: ["2027-03-25"],
});

test("Registrar actual table structure, explicit year, Toronto civil dates and full-term distinction", () => {
  assert.deepEqual(planningDates(winter), {
    start: "2027-01-04",
    finish: "2027-04-22",
  });
  assert.equal(winter.classes.end, "2027-04-07");
  assert.equal(spring.session, "full-term");
  assert.equal(spring.exams, undefined);
  assert.equal(suggestedTerm(terms, "2026-12-31")?.key, "2027 Winter");
  assert.equal(suggestedTerm(terms, "2028-01-01"), undefined);
  assert.throws(() => parseRegistrar(""));
  assert.throws(() =>
    parseRegistrar(html.replace("Spring/summer term 2027", "Unknown")),
  );
  assert.throws(() =>
    parseRegistrar(html.replace("Monday, January 4", "Tuesday, January 4")),
  );
  assert.throws(() => parseRegistrar(html.replace("Friday, March 26", "TBA")));
  assert.throws(() =>
    parseRegistrar(html.replace("Mid-term recess", "Unknown")),
  );
});
test("official breaks are separate from custom dates and preserve attendance, explicit and edited meetings", () => {
  const input = opts();
  const result = reconcileAcademicCalendar(input, verified(), "2027-01-01");
  assert.deepEqual(
    result.items.map((i) => i.id),
    ["attended", "explicit", "manual", "note", "other", "historical"],
  );
  assert.equal(result.academicCalendarHeld?.[0].item.id, "hidden");
  assert.equal(result.nonTeachingDates?.[0], "2027-03-25");
  assert.equal(effectiveNonTeachingDates(result).length, 9);
  assert.ok(effectiveNonTeachingDates(result).includes("2027-03-26"));
  assert.notEqual(configSignature(result), configSignature(input));
  assert.equal(
    reconcileAcademicCalendar(
      result,
      { ...verified(), status: "failed" },
      "2027-01-01",
    ),
    result,
  );
  const changed = reconcileAcademicCalendar(result, nextCalendar, "2027-01-01");
  assert.ok(changed.items.some((i) => i.id === "hidden"));
  assert.equal(changed.academicCalendarHeld?.[0].item.id, "other");
  assert.ok(!changed.items.some((i) => i.id === "other"));
  assert.equal(
    reconcileAcademicCalendar(changed, nextCalendar, "2027-01-01"),
    changed,
  );
  const optOut = reconcileAcademicCalendar(
    { ...changed, useAcademicCalendar: false },
    undefined,
    "2027-01-01",
  );
  assert.equal(optOut.academicCalendar, undefined);
  assert.ok(optOut.items.some((i) => i.id === "other"));
  assert.deepEqual(effectiveNonTeachingDates(optOut), ["2027-03-25"]);
  const past = reconcileAcademicCalendar(result, nextCalendar, "2027-03-01");
  assert.ok(!past.items.some((i) => i.id === "hidden"));
  assert.ok(past.academicCalendarHeld?.some((x) => x.item.id === "hidden"));
});
test("manual fallback and custom planning dates never alter explicit portal term", () => {
  const initial = {
    ...empty,
    term: "Winter",
    autoCourses: true,
    zone: "America/Toronto",
    portalTerm: winter.key,
    start: "2026-12-29",
    finish: "2027-04-30",
    useAcademicCalendar: false,
  };
  assert.equal(portalStart(initial), "2027-01-01");
  assert.equal(reconcileAcademicCalendar(initial, undefined), initial);
  const enabled = { ...initial, useAcademicCalendar: true };
  assert.deepEqual(applyDelta(initial, createDelta(initial, enabled)), enabled);
  assert.deepEqual(
    reconcileAcademicCalendar(enabled, verified(), "2026-12-31").start,
    initial.start,
  );
});
test("central DB lease, last-good retention, stale generation, planner CAS and protected held rows", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2026-12-31T12:00:00Z"),
  });
  const dir = await mkdtemp(join(tmpdir(), "lock-calendar-"));
  process.env.TURSO_DATABASE_URL = "file:" + join(dir, "db.sqlite");
  const now = Date.now();
  try {
    await migrate(getDb(), { migrationsFolder: "./drizzle" });
    assert.equal((await readCalendar()).status, "unavailable");
    assert.equal(
      (await refreshCalendar(async () => html, now)).outcome,
      "verified",
    );
    const initial = await readCalendar();
    assert.equal(initial.revision, 1);
    assert.equal(
      (
        await refreshCalendar(async () => {
          throw Error("duplicate must not fetch");
        }, now + 1)
      ).outcome,
      "not_due",
    );
    assert.equal(
      (await refreshCalendar(async () => "", now + 86400000)).outcome,
      "failed",
    );
    assert.deepEqual((await readCalendar()).terms, initial.terms);
    assert.equal((await readCalendar()).verifiedAt, initial.verifiedAt);
    let resolve!: (value: string) => void;
    let started!: () => void;
    const entered = new Promise<void>((r) => {
      started = r;
    });
    const old = refreshCalendar(
      () => {
        started();
        return new Promise<string>((r) => {
          resolve = r;
        });
      },
      now + 2 * 86400000,
    );
    await entered;
    assert.equal(
      (await refreshCalendar(async () => html, now + 2 * 86400000 + 1)).outcome,
      "not_due",
    );
    assert.equal(
      (
        await refreshCalendar(
          async () => changedHtml,
          now + 2 * 86400000 + 121000,
        )
      ).outcome,
      "verified",
    );
    resolve(html);
    assert.equal((await old).outcome, "superseded");
    assert.equal((await readCalendar()).revision, 2);
    assert.deepEqual((await readCalendar()).terms, nextCalendar.terms);
    const base = await load("calendar-a");
    const dates = opts();
    // Use dates in the future relative to the real Toronto clock. The fixture
    // intentionally represents the upcoming 2027 term.
    assert.ok(await write(base, dates));
    let loaded = await load("calendar-a");
    assert.equal(loaded.data.academicCalendar?.revision, 2);
    assert.equal(loaded.data.semesterId, dates.semesterId);
    assert.equal(
      (await loadPlanner("calendar-a")).data.academicCalendarHeld,
      undefined,
    );
    const previous = loaded;
    await refreshCalendar(async () => html, now + 3 * 86400000 + 121000);
    assert.equal(
      await write(previous, { ...previous.data, term: "stale" }),
      undefined,
    );
    assert.ok((await readRevision("calendar-a")) > previous.revision);
    loaded = await load("calendar-a");
    assert.equal(loaded.data.academicCalendar?.revision, 3);
    assert.equal(loaded.data.start, dates.start);
    assert.throws(
      () =>
        assertScope(loaded.data, {
          semesterId: previous.data.semesterId,
          syncConfigVersion: previous.data.syncConfigVersion,
        }),
      /configuration changed/,
    );
    // Forged client calendar state is ignored by write.
    const forged = {
      ...loaded.data,
      academicCalendar: {
        term: winter.key,
        revision: 999,
        dates: ["2027-01-04"],
      },
      academicCalendarHeld: [],
    };
    assert.ok(await write(loaded, forged));
    loaded = await load("calendar-a");
    assert.equal(loaded.data.academicCalendar?.revision, 3);
    const other = await load("calendar-b");
    assert.equal(other.revision, 0);
    assert.equal(other.data.academicCalendar, undefined);
    const reset = {
      ...empty,
      term: "Winter reset",
      portalTerm: winter.key,
      start: loaded.data.start,
      finish: loaded.data.finish,
      zone: "America/Toronto",
      autoCourses: true,
    };
    assert.ok(
      await resetSemester(loaded, reset, {
        semesterId: loaded.data.semesterId!,
        revision: loaded.revision,
      }),
    );
    const fresh = await load("calendar-a");
    assert.throws(
      () =>
        assertScope(fresh.data, {
          semesterId: loaded.data.semesterId,
          syncConfigVersion: loaded.data.syncConfigVersion,
        }),
      /semester changed/,
    );
    assert.equal(fresh.data.academicCalendarHeld, undefined);
    assert.equal(
      (
        await cron(
          new Request("https://fixture.test/api/cron/academic-calendar"),
        )
      ).status,
      401,
    );
  } finally {
    getClient().close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("Mosaic collector configuration suppresses only generated occurrences, not explicit meetings; server validates same scope", () => {
  const base = { ...opts(), courses: ["COMPSCI 1DM3", "CS 202"], items: [] };
  const data = reconcileAcademicCalendar(base, verified(), "2026-12-31");
  const cfg = {
    courses: data.courses,
    start: data.start,
    finish: data.finish,
    zone: data.zone,
    portalTerm: data.portalTerm,
    portalStart: portalStart(data),
    nonTeachingDates: effectiveNonTeachingDates(data),
  };
  const row = (...texts: string[]) => texts.map((text) => ({ text }));
  const page = {
    status: "visible",
    title: "Winter 2027 timetable",
    headings: [],
    cards: [],
    materials: [],
    tables: [
      {
        headers: [
          "Course",
          "Start date",
          "End date",
          "Days",
          "Start time",
          "End time",
          "Room",
          "Component",
        ],
        rows: [
          row(
            "COMPSCI 1DM3",
            "2027-02-08",
            "2027-02-22",
            "Mo",
            "09:00",
            "10:00",
            "Room 1",
            "Lecture",
          ),
          row(
            "COMPSCI 1DM3",
            "2027-02-15",
            "2027-02-15",
            "Mo",
            "11:00",
            "12:00",
            "Room 2",
            "Tutorial",
          ),
        ],
      },
    ],
  };
  const parsed = parsePage(page, cfg, "Mosaic");
  assert.deepEqual(parsed.map((i) => i.date).sort(), [
    "2027-02-08",
    "2027-02-15",
    "2027-02-22",
  ]);
  const beforeFilter = parsePage(
    page,
    { ...cfg, nonTeachingDates: [] },
    "Mosaic",
  );
  const result = ingestCompanion(data, [
    { source: "Mosaic", outcome: "partial", items: beforeFilter },
  ]);
  assert.equal(result.receipts[0].added, 3);
  assert.deepEqual(result.data.items.map((i) => i.date).sort(), [
    "2027-02-08",
    "2027-02-15",
    "2027-02-22",
  ]);
});
