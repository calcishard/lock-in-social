import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { empty, newItem, type Data } from "@/app/model";
import { initializeContract } from "@/app/sync/companion-contract";
import { acceptBatch } from "@/app/sync/companion-batches";
import { ingestCompanion, type Report } from "@/app/sync/companion";
import { applyCompanionReport, approveCompanion, stageCompanion } from "@/app/sync/companion-review";
import { parseImportantDates } from "@/app/sync/childsmath";
import { parseCalendarResult, reconcileCalendar } from "@/app/sync/calendar";
import { createDelta, applyDelta } from "@/app/planner/delta";
import { makeBatches } from "../extension/batches.js";
import { parsePage } from "../extension/parser.js";

const code = "MATH 1ZB3";
const setup = (): Data => initializeContract({
  ...structuredClone(empty), courses: [code], names: [""], times: ["09:00"],
  autoCourses: true, start: "2027-01-04", finish: "2027-04-22", zone: "America/Toronto",
});
const assignment = { course: code, title: "Assignment #1", type: "Assignment", sourceId: "a1", date: "2027-01-15", time: "23:59" };
const report = (items: Report["items"], source: Report["source"] = "Avenue"): Report => ({ source, outcome: "partial", courses: [code], items });
function approved(source: Report["source"] = "Avenue") {
  const d = setup();
  return { ...d, companionSources: { [source]: { approvedCourses: [code] } } };
}
function batches(d: Data, r: Report) {
  return makeBatches(r, d, { complete: true, reasons: [], rows: r.items.length, courses: r.courses!.length });
}
test("04 shared course URL and title cannot claim an independent manual task", () => {
  const data = approved();
  const url = "https://avenue.cllmcmaster.ca/d2l/home/100";
  const manual = { ...newItem("Assignment", 0, data.start), title: assignment.title, date: assignment.date, source: "Avenue", url, notes: "My task", imported: false };
  data.items = [manual];
  const r = applyCompanionReport(data, report([{ ...assignment, url }]));
  assert.equal(r.data.items.length, 2);
  assert.deepEqual(r.data.items.find(i => i.id === manual.id), manual);
});
test("04 shared provider and date with two different titles survives both ingestion paths", () => {
  const rows = [assignment, { ...assignment, title: "Assignment revised" }];
  for (const result of [
    stageCompanion(setup(), [report(rows)]),
    ingestCompanion(approved(), [report(rows)]),
    (() => { const r = applyCompanionReport(approved(), report(rows)); return { data: r.data, receipts: [r.receipt] }; })(),
  ]) {
    assert.equal(result.data.items.length, 0);
    assert.equal(result.data.companionDraft?.reports[0].items.length, 2);
    assert.equal(result.receipts[0].conflicts, 2);
    assert.equal(result.receipts[0].skipped, 0);
    assert.throws(() => approveCompanion(result.data, result.data.companionDraft!.id, [], []), /conflicting portal/i);
  }
});
test("05 delayed cross-device completed replay never clears a subsequent correction", () => {
  const data = approved();
  const a = batches(data, report([assignment]))[0];
  const first = acceptBatch(data, "device-a", a);
  const b = batches(first.data, report([{ ...assignment, date: "2027-01-22" }]))[0];
  const second = acceptBatch(first.data, "device-b", b);
  assert.equal(second.data.conflicts?.length, 1);
  const replay = acceptBatch(JSON.parse(JSON.stringify(second.data)), "device-a", a);
  assert.equal(replay.changed, false);
  assert.deepEqual(replay.receipt, first.receipt);
  assert.deepEqual(replay.data, JSON.parse(JSON.stringify(second.data)));
});
const dates = readFileSync(new URL("./fixtures/change-set-3/childsmath.html", import.meta.url), "utf8");
const lines = [...dates.matchAll(/<li>([^<]+)<\/li>/g)].map(m => m[1]);
const cfg = { courses: [code], start: "2027-01-04", finish: "2027-04-22", zone: "America/Toronto" };
test("08 nine deadlines and two observed releases survive parser, batch preview and approval", () => {
  const rows = parsePage({
    status: "visible", title: code + " Winter 2027", datedLines: lines,
    cards: [{ title: "Assignment #1", due: "January 15, 2027 11:59pm EST", available: true, closing: "January 17, 2027 10:00 EST" }, { title: "Assignment #2", due: "January 22, 2027 11:59pm EST", available: true }],
  }, cfg, "ChildsMath");
  const d = setup();
  const r = report(rows, "ChildsMath");
  const staged = batches(d, r).reduce((s, batch) => acceptBatch(s, "device", batch).data, d);
  const direct = ingestCompanion(approved("ChildsMath"), [r]).data;
  const result = approveCompanion(staged, staged.companionDraft!.id, [], []).data;
  for (const out of [direct, result]) {
    assert.equal(out.items.filter(i => i.type === "Assignment").length, 9);
    assert.equal(out.items.filter(i => i.availableSince).length, 2);
    assert.equal(out.items.find(i => i.title === "Assignment #1")?.closingDate, "2027-01-17");
    assert.equal(out.items.find(i => i.title === "Assignment #1")?.closingTime, "10:00");
    assert.deepEqual(out.items.filter(i => i.type === "Test").map(i => i.time), ["", ""]);
  }
});
test("08 manual ChildsMath separates due, close and date-only tests, converting explicit timezone labels", () => {
  const rows = parseImportantDates(lines.join("\n"), 0, setup());
  assert.equal(rows.filter(i => i.type === "Assignment").length, 9);
  assert.deepEqual(rows.filter(i => i.type === "Test").map(i => i.time), ["", ""]);
  assert.equal(parseImportantDates("Assignment\tCloses\nAssignment 1\tJan 15 23:59", 0, setup()).length, 0);
  assert.equal(parseImportantDates("Assignment 1 closes Jan 15 23:59", 0, setup()).length, 0);
  const combined = parseImportantDates("Assignment\tDue Date\tCloses\nAssignment 1\tJan 15 23:59 EST\tJan 16 10:00 EST", 0, setup())[0];
  assert.equal(combined.closingDate, "2027-01-16");
  assert.equal(combined.closingTime, "10:00");
  const zone = { ...setup(), zone: "America/Vancouver" };
  assert.equal(parseImportantDates("Assignment 1 due Jan 15 11:59pm EST", 0, zone)[0].time, "20:59");
  const extended = parsePage({ status: "visible", title: code + " Winter 2027", datedLines: ["Assignment #1: January 15, 2027 11:59pm EST"] }, { ...cfg, zone: zone.zone }, "ChildsMath");
  assert.equal(extended[0].time, "20:59");
});
test("09 break-only delta persists and batch patterns cannot resurrect a skipped lecture", () => {
  const d = approved("Mosaic");
  const breaks = { ...d, nonTeachingDates: ["2027-01-15"] };
  assert.deepEqual(applyDelta(d, createDelta(d, breaks))?.nonTeachingDates, breaks.nonTeachingDates);
  const row = { ...assignment, title: "Lecture", type: "Class", schedulePattern: true, time: "09:30", end: "10:20" };
  const result = acceptBatch(breaks, "device", batches(breaks, report([row], "Mosaic"))[0]);
  assert.equal(result.data.items.length, 0);
  const next = acceptBatch(d, "device", batches(d, report([row], "Mosaic"))[0]);
  assert.equal(next.data.items[0].schedulePattern, true);
});
test("09 moved occurrence outside term removes its stale future slot but never touches excluded courses", async () => {
  const raw = readFileSync(new URL("./fixtures/change-set-3/calendar.ics", import.meta.url), "utf8");
  const d = { ...setup(), courses: ["COMPSCI 1DM3"] };
  const original = await parseCalendarResult(raw.replace(/BEGIN:VEVENT\r?\nUID:section-a\r?\nRECURRENCE-ID[^]*?END:VEVENT\r?\n/g, ""), "Mosaic", -2, d);
  const previous = { ...d, items: original.items.map(i => ({ ...i, imported: true })) };
  const moved = raw.replace("20270320T103000", "20270520T103000").replace("20270320T112000", "20270520T112000");
  const parsed = await parseCalendarResult(moved, "Mosaic", -2, d);
  const reconciled = reconcileCalendar(previous, parsed, "Mosaic", "2027-03-01");
  assert.ok(!reconciled.data.items.some(i => i.group === "section-a" && i.date === "2027-03-19"));
  const excluded = reconcileCalendar({ ...previous, excluded: [0] }, { ...parsed, items: [] }, "Mosaic", "2027-03-01");
  assert.deepEqual(excluded.data.items, previous.items);
});
