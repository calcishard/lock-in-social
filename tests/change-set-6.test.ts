import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { add, todayISO } from "@/app/dates";
import { empty, newItem, type Data } from "@/app/model";
import { initializeContract } from "@/app/sync/companion-contract";
import { acceptBatch, reserveScan } from "@/app/sync/companion-batches";
import { ingestCompanion, type Report } from "@/app/sync/companion";
import {
  applyCompanionReport,
  approveCompanion,
  stageCompanion,
} from "@/app/sync/companion-review";
import { ingestChilds, parseImportantDates } from "@/app/sync/childsmath";
import { parseCalendarResult, reconcileCalendar } from "@/app/sync/calendar";
import { releaseDay } from "@/app/planner/release";
import { createDelta, applyDelta } from "@/app/planner/delta";
import { makeBatches } from "../extension/batches.js";
import { parsePage } from "../extension/parser.js";

const code = "MATH 1ZB3";
const setup = (): Data =>
  initializeContract({
    ...structuredClone(empty),
    courses: [code],
    names: [""],
    times: ["09:00"],
    term: "Winter",
    autoCourses: true,
    start: "2027-01-04",
    finish: "2027-04-22",
    zone: "America/Toronto",
  });
const assignment = {
  course: code,
  title: "Assignment #1",
  type: "Assignment",
  sourceId: "a1",
  date: "2027-01-15",
  time: "23:59",
};
const report = (
  items: Report["items"],
  source: Report["source"] = "Avenue",
): Report => ({ source, outcome: "partial", courses: [code], items });
function approved(source: Report["source"] = "Avenue") {
  const d = setup();
  return { ...d, companionSources: { [source]: { approvedCourses: [code] } } };
}
function batches(d: Data, r: Report) {
  return makeBatches(r, d, {
    complete: true,
    reasons: [],
    rows: r.items.length,
    courses: r.courses!.length,
  });
}
test("04 shared course URL and title cannot claim an independent manual task", () => {
  const data = approved();
  const url = "https://avenue.cllmcmaster.ca/d2l/home/100";
  const manual = {
    ...newItem("Assignment", 0, data.start),
    id: "manual-task",
    title: assignment.title,
    date: assignment.date,
    source: "Avenue",
    url,
    notes: "My task",
    imported: false,
  };
  data.items = [manual];
  const r = applyCompanionReport(data, report([{ ...assignment, url }]));
  assert.equal(r.data.items.length, 2);
  assert.deepEqual(
    r.data.items.find((i) => i.id === manual.id),
    manual,
  );
});
test("04 shared provider and date with two different titles survives both ingestion paths", () => {
  const rows = [assignment, { ...assignment, title: "Assignment revised" }];
  for (const result of [
    stageCompanion(setup(), [report(rows)]),
    ingestCompanion(approved(), [report(rows)]),
    (() => {
      const r = applyCompanionReport(approved(), report(rows));
      return { data: r.data, receipts: [r.receipt] };
    })(),
  ]) {
    assert.equal(result.data.items.length, 0);
    assert.equal(result.data.companionDraft?.reports[0].items.length, 2);
    assert.equal(result.receipts[0].conflicts, 2);
    assert.equal(result.receipts[0].skipped, 0);
    assert.throws(
      () =>
        approveCompanion(result.data, result.data.companionDraft!.id, [], []),
      /conflicting portal/i,
    );
  }
});
test("05 delayed cross-device completed replay never clears a subsequent correction", () => {
  const data = approved();
  const a = batches(data, report([assignment]))[0];
  const first = acceptBatch(data, "device-a", a);
  const b = batches(
    first.data,
    report([{ ...assignment, date: "2027-01-22" }]),
  )[0];
  const second = acceptBatch(first.data, "device-b", b);
  assert.equal(second.data.conflicts?.length, 1);
  const replay = acceptBatch(
    JSON.parse(JSON.stringify(second.data)),
    "device-a",
    a,
  );
  assert.equal(replay.changed, false);
  assert.deepEqual(replay.receipt, JSON.parse(JSON.stringify(first.receipt)));
  assert.deepEqual(replay.data, JSON.parse(JSON.stringify(second.data)));
});
const dates = readFileSync(
  new URL("./fixtures/change-set-3/childsmath.html", import.meta.url),
  "utf8",
);
const lines = [...dates.matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]);
const cfg = {
  courses: [code],
  start: "2027-01-04",
  finish: "2027-04-22",
  zone: "America/Toronto",
};
test("08 nine deadlines and two observed releases survive parser, batch preview and approval", () => {
  const rows = parsePage(
    {
      status: "visible",
      title: code + " Winter 2027",
      datedLines: lines,
      cards: [
        {
          title: "Assignment #1",
          due: "January 15, 2027 11:59pm EST",
          available: true,
          closing: "January 17, 2027 10:00 EST",
        },
        {
          title: "Assignment #2",
          due: "January 22, 2027 11:59pm EST",
          available: true,
        },
      ],
    },
    cfg,
    "ChildsMath",
  );
  const d = setup();
  const r = report(rows, "ChildsMath");
  const staged = batches(d, r).reduce(
    (s, batch) => acceptBatch(s, "device", batch).data,
    d,
  );
  const direct = ingestCompanion(approved("ChildsMath"), [r]).data;
  const result = approveCompanion(
    staged,
    staged.companionDraft!.id,
    [],
    [],
  ).data;
  const manual = ingestChilds(setup(), {
    outcome: "checked",
    checkedCourses: [code],
    items: rows,
  }).data;
  for (const out of [direct, manual, result]) {
    assert.equal(out.items.filter((i) => i.type === "Assignment").length, 9);
    assert.equal(out.items.filter((i) => i.availableSince).length, 2);
    assert.equal(
      out.items.filter((i) => i.type === "Assignment" && releaseDay(i)).length,
      2,
    );
    assert.equal(
      out.items.find((i) => i.title === "Assignment #1")?.closingDate,
      "2027-01-17",
    );
    assert.equal(
      out.items.find((i) => i.title === "Assignment #1")?.closingTime,
      "10:00",
    );
    assert.deepEqual(
      out.items.filter((i) => i.type === "Test").map((i) => i.time),
      ["", ""],
    );
  }
});
test("08 manual ChildsMath separates due, close and date-only tests, converting explicit timezone labels", () => {
  const rows = parseImportantDates(lines.join("\n"), 0, setup());
  assert.equal(rows.filter((i) => i.type === "Assignment").length, 9);
  assert.deepEqual(
    rows.filter((i) => i.type === "Test").map((i) => i.time),
    ["", ""],
  );
  assert.equal(
    parseImportantDates(
      "Assignment\tCloses\nAssignment 1\tJan 15 23:59",
      0,
      setup(),
    ).length,
    0,
  );
  assert.equal(
    parseImportantDates("Assignment 1 closes Jan 15 23:59", 0, setup()).length,
    0,
  );
  const combined = parseImportantDates(
    "Assignment\tDue Date\tCloses\nAssignment 1\tJan 15 23:59 EST\tJan 16 10:00 EST",
    0,
    setup(),
  )[0];
  assert.equal(combined.closingDate, "2027-01-16");
  assert.equal(combined.closingTime, "10:00");
  const zone = { ...setup(), zone: "America/Los_Angeles" };
  assert.equal(
    parseImportantDates("Assignment 1 due Jan 15 11:59pm EST", 0, zone)[0].time,
    "20:59",
  );
  const extended = parsePage(
    {
      status: "visible",
      title: code + " Winter 2027",
      datedLines: ["Assignment #1: January 15, 2027 11:59pm EST"],
    },
    { ...cfg, zone: zone.zone },
    "ChildsMath",
  );
  assert.equal(extended[0].time, "20:59");
});
test("09 break-only delta persists and batch patterns cannot resurrect a skipped lecture", () => {
  const d = approved("Mosaic");
  const breaks = { ...d, nonTeachingDates: ["2027-01-15"] };
  assert.deepEqual(
    applyDelta(d, createDelta(d, breaks))?.nonTeachingDates,
    breaks.nonTeachingDates,
  );
  const row = {
    ...assignment,
    title: "Lecture",
    type: "Class",
    schedulePattern: true,
    time: "09:30",
    end: "10:20",
  };
  const result = acceptBatch(
    breaks,
    "device",
    batches(breaks, report([row], "Mosaic"))[0],
  );
  assert.equal(result.data.items.length, 0);
  const next = acceptBatch(d, "device", batches(d, report([row], "Mosaic"))[0]);
  assert.equal(next.data.items[0].schedulePattern, true);
});
test("09 moved occurrence outside term removes its stale future slot but never touches excluded courses", async () => {
  const raw = readFileSync(
    new URL("./fixtures/change-set-3/calendar.ics", import.meta.url),
    "utf8",
  );
  const d = { ...setup(), courses: ["COMPSCI 1DM3"] };
  const original = await parseCalendarResult(
    raw.replace(
      /BEGIN:VEVENT\r?\nUID:section-a\r?\nRECURRENCE-ID[^]*?END:VEVENT\r?\n/g,
      "",
    ),
    "Mosaic",
    -2,
    d,
  );
  const previous = {
    ...d,
    items: original.items.map((i) => ({ ...i, imported: true })),
  };
  const moved = raw
    .replace("20270320T103000", "20270520T103000")
    .replace("20270320T112000", "20270520T112000");
  const parsed = await parseCalendarResult(moved, "Mosaic", -2, d);
  const reconciled = reconcileCalendar(
    previous,
    parsed,
    "Mosaic",
    "2027-03-01",
  );
  assert.ok(
    !reconciled.data.items.some(
      (i) => i.group === "section-a" && i.date === "2027-03-19",
    ),
  );
  const excluded = reconcileCalendar(
    { ...previous, excluded: [0] },
    { ...parsed, items: [] },
    "Mosaic",
    "2027-03-01",
  );
  assert.deepEqual(excluded.data.items, previous.items);
});

test("05 compacted scan tombstones survive storage reload and reject stale retries", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  const { getDb, getClient } = await import("@/db");
  const { load, loadPlanner, write } = await import("@/app/server/store");
  const dir = await mkdtemp(join(tmpdir(), "lock-in-scan-history-"));
  const old = process.env.TURSO_DATABASE_URL;
  process.env.TURSO_DATABASE_URL = "file:" + join(dir, "test.db");
  try {
    await migrate(getDb(), { migrationsFolder: "./drizzle" });
    const d = approved();
    d.term = "Winter";
    assert.ok(await write(await load("scan-owner"), d));
    // The first DB write initializes the server contract. Approve that scope.
    const initial = await load("scan-owner");
    assert.ok(
      await write(initial, {
        ...initial.data,
        companionSources: { Avenue: { approvedCourses: [code] } },
      }),
    );
    const base = await load("scan-owner");
    const a = batches(base.data, report([assignment]))[0];
    let snapshot = base;
    for (let n = 0; n < 9; n++) {
      const batch =
        n === 0
          ? a
          : batches(
              snapshot.data,
              report([{ ...assignment, date: "2027-01-22" }]),
            )[0];
      const accepted = acceptBatch(
        snapshot.data,
        n === 0 ? "device-a" : "device-b",
        batch,
      );
      assert.ok(await write(snapshot, accepted.data));
      snapshot = await load("scan-owner");
    }
    assert.equal(snapshot.data.conflicts?.[0].incoming.date, "2027-01-22");
    assert.throws(
      () => acceptBatch(snapshot.data, "device-a", a),
      /scan superseded/,
    );
    assert.ok(
      snapshot.data.companionSources?.Avenue?.scanHistory?.ids.includes(
        a.scanId,
      ),
    );
    assert.equal(
      (await loadPlanner("scan-owner")).data.companionSources.Avenue
        .scanHistory,
      undefined,
    );
    assert.equal((await load("scan-owner")).revision, snapshot.revision);
  } finally {
    if (old === undefined) delete process.env.TURSO_DATABASE_URL;
    else process.env.TURSO_DATABASE_URL = old;
    getClient().close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("08 observed availability and closing metadata survive a later preview that omits them", () => {
  const d = setup();
  const row = {
    ...assignment,
    available: true,
    availableSince: add(todayISO(d.zone), -1),
    closingDate: "2027-01-17",
    closingTime: "10:00",
  };
  const first = acceptBatch(
    d,
    "device",
    batches(d, report([row], "ChildsMath"))[0],
  );
  const second = acceptBatch(
    first.data,
    "device",
    batches(first.data, report([assignment], "ChildsMath"))[0],
  );
  const item = approveCompanion(
    second.data,
    second.data.companionDraft!.id,
    [],
    [],
  ).data.items[0];
  assert.equal(item.availableSince, row.availableSince);
  assert.equal(item.closingDate, row.closingDate);
  assert.equal(item.closingTime, row.closingTime);
});

test("09 importer invalidates cancellation-only previews on source and course scope changes", async () => {
  const { build } = await import("esbuild");
  const { JSDOM } = await import("jsdom");
  const bundle = await build({
    entryPoints: ["tests/fixtures/import-preview.tsx"],
    bundle: true,
    write: false,
    platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const dom = new JSDOM('<div id="root"></div><pre id="result">RUNNING</pre>', {
    url: "https://lock-in-fixture.invalid",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  try {
    Object.assign(dom.window, { TextEncoder, TextDecoder, structuredClone });
    dom.window.eval(bundle.outputFiles[0].text);
    const result = dom.window.document.getElementById("result")!;
    for (let i = 0; i < 200 && result.textContent === "RUNNING"; i++)
      await new Promise((r) => setTimeout(r, 40));
    assert.equal(result.textContent, "PASS");
  } finally {
    dom.window.close();
  }
});

test("06 stale open-tab observations cannot withdraw a verified pending correction", () => {
  const d = approved();
  const first = acceptBatch(d, "device", batches(d, report([assignment]))[0]);
  const later = acceptBatch(
    first.data,
    "device",
    batches(first.data, report([{ ...assignment, date: "2027-01-22" }]))[0],
  );
  const stale = makeBatches(report([assignment]), later.data, {
    complete: false,
    reasons: [
      "navigation disabled; open page not freshness verified",
      "course navigation disabled",
    ],
    rows: 1,
    courses: 1,
  })[0];
  const result = acceptBatch(later.data, "device", stale);
  assert.deepEqual(result.data.items, later.data.items);
  assert.deepEqual(result.data.conflicts, later.data.conflicts);
  assert.equal(
    result.data.companionSources?.Avenue?.lastUsable?.at,
    later.data.companionSources?.Avenue?.lastUsable?.at,
  );
  assert.equal(result.receipt.outcome, "unavailable");
});

test("11 archived attendance is excluded from progress while sync-excluded attendance counts", async () => {
  const { progressFor } = await import("@/app/planner/selectors");
  const d = setup();
  d.courses.push("COMPSCI 1DM3");
  d.archivedCourses = [0];
  d.excluded = [0, 1];
  d.items = [0, 1].map((c) => ({
    ...newItem("Class", c, d.start),
    id: "class-" + c,
    status: "Attended",
  }));
  const stats = progressFor(d, d.start, d.finish);
  assert.equal(stats.total.classes, 1);
  assert.equal(stats.total.att, 1);
  assert.equal(stats.byCourse[1].att, 1);
});

test("11 archived classes cannot be checked in, while sync-excluded classes remain eligible", async () => {
  const { attendanceEligible } = await import("@/app/planner/location");
  const d = setup();
  d.courses.push("OTHER 300");
  d.archivedCourses = [0];
  d.excluded = [0, 1];
  const item = {
    ...newItem("Class", 0, d.start),
    date: d.start,
    time: "09:00",
    end: "10:00",
  };
  assert.equal(attendanceEligible(d, item, d.start, "09:15"), false);
  assert.equal(
    attendanceEligible(d, { ...item, c: 1 }, d.start, "09:15"),
    true,
  );
});

test("11 solo and room course eligibility distinguishes sync exclusions from archival", async () => {
  const { studyCourseEligible } = await import("@/app/planner/solo-timer");
  const data = setup();
  assert.equal(studyCourseEligible({ ...data, excluded: [0] }, 0), true);
  assert.equal(
    studyCourseEligible({ ...data, archivedCourses: [0] }, 0),
    false,
  );
  assert.equal(studyCourseEligible(data, 100), false);
});

test("05 a never-delivered older scan cannot withdraw a newer correction", () => {
  const d = approved();
  const base = acceptBatch(
    d,
    "initial",
    batches(d, report([assignment]))[0],
  ).data;
  const firstScan = batches(base, report([assignment]))[0];
  const ra = reserveScan(base, "device-a", "Avenue", firstScan.scanId);
  const secondScan = batches(
    ra.data,
    report([{ ...assignment, date: "2027-01-22" }]),
  )[0];
  const rb = reserveScan(ra.data, "device-b", "Avenue", secondScan.scanId);
  const a = { ...firstScan, scanGeneration: ra.scanGeneration };
  const b = { ...secondScan, scanGeneration: rb.scanGeneration };
  assert.equal(ra.scanGeneration, 1);
  assert.equal(rb.scanGeneration, 2);
  const renewed = reserveScan(rb.data, "device-a", "Avenue", a.scanId);
  assert.equal(renewed.scanGeneration, 1);
  assert.equal(renewed.changed, false);
  const second = acceptBatch(rb.data, "device-b", b);
  assert.equal(second.data.conflicts?.length, 1);
  assert.throws(
    () => acceptBatch(second.data, "device-a", a),
    /scan superseded/,
  );
  assert.equal(second.data.conflicts?.[0].incoming.date, "2027-01-22");
  assert.equal(acceptBatch(second.data, "device-b", b).changed, false);
  const persisted = JSON.parse(JSON.stringify(second.data)) as Data;
  assert.throws(() => acceptBatch(persisted, "device-a", a), /scan superseded/);
  assert.throws(
    () => acceptBatch(persisted, "device-a", { ...a, scanGeneration: 3 }),
    /scan superseded/,
  );
});

test("08 literal Closing date column survives parsing", () => {
  const rows = parsePage(
    {
      status: "visible",
      title: code + " Winter 2027",
      tables: [
        {
          headers: ["Assignment", "Due Date", "Closing date", "Closing time"],
          rows: [
            [
              { text: "Assignment 1" },
              { text: "January 15, 2027 11:59pm" },
              { text: "January 17, 2027" },
              { text: "10:00" },
            ],
          ],
        },
      ],
    },
    cfg,
    "Avenue",
  );
  assert.equal(rows[0]?.closingDate, "2027-01-17");
  assert.equal(rows[0]?.closingTime, "10:00");
});

test("08 pending correction refreshes closing metadata with unchanged due date", () => {
  const data = approved();
  const first = applyCompanionReport(data, report([assignment])).data;
  const row = {
    ...assignment,
    date: "2027-01-22",
    closingDate: "2027-01-23",
    closingTime: "10:00",
  };
  const pending = applyCompanionReport(first, report([row])).data;
  const next = applyCompanionReport(
    pending,
    report([{ ...row, closingDate: "2027-01-26", closingTime: "12:00" }]),
  ).data;
  assert.equal(next.conflicts?.[0].incoming.closingDate, "2027-01-26");
  assert.equal(next.conflicts?.[0].incoming.closingTime, "12:00");
});

test("09 a single event moved outside the semester removes only its stale future occurrence", async () => {
  const d = setup();
  const calendar = (date: string) =>
    [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:single",
      "SUMMARY:MATH 1ZB3 Lecture",
      "DTSTART;TZID=America/Toronto:" + date + "T103000",
      "DTEND;TZID=America/Toronto:" + date + "T112000",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
  const first = await parseCalendarResult(
    calendar("20270319"),
    "Mosaic",
    -2,
    d,
  );
  const item = { ...first.items[0], imported: true };
  const previous = {
    ...d,
    items: [
      item,
      { ...item, id: "historical", date: "2027-01-15", status: "Attended" },
      { ...item, id: "other-source", source: "Timetable" },
    ],
  };
  const result = await parseCalendarResult(
    calendar("20270519"),
    "Mosaic",
    -2,
    d,
  );
  assert.equal(result.items.length, 0);
  const next = reconcileCalendar(previous, result, "Mosaic", "2027-03-01");
  assert.deepEqual(
    next.data.items.map((i) => i.id),
    ["historical", "other-source"],
  );
});
