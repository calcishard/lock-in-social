import { parseCalendar } from "@/app/sync/imports";
import assert from "node:assert/strict";
import test from "node:test";
import { newItem } from "@/app/model";
import { changeKey, merge } from "@/app/sync/merge";
import { parseImportantDates } from "@/app/sync/childsmath";
import { semester, monday } from "./semester";
const assignment = {
  ...newItem("Assignment", 0, monday),
  title: "Assignment 1",
  date: "2027-01-12",
  source: "Avenue",
  id: "a",
  external: "assignment1",
};
test("repeat imports are idempotent and scoped to a course", () => {
  const first = merge(semester(), [
    assignment,
    assignment,
    { ...assignment, id: "b", c: 1 },
  ]);
  assert.equal(first.added, 2);
  const second = merge(first.data, [assignment]);
  assert.equal(second.updated, 0);
  assert.deepEqual(second.data, first.data);
});
test("hold changed dates once, preserve progress and ignore completed work", () => {
  const data = semester();
  data.items = [{ ...assignment, done: 35, notes: "Draft" }];
  const moved = { ...assignment, date: "2027-01-15" };
  const pending = merge(data, [moved, moved]);
  assert.equal(pending.held, 1);
  assert.equal(pending.data.conflicts?.length, 1);
  assert.deepEqual(pending.data.items, data.items);
  data.items[0].status = "Completed";
  assert.equal(merge(data, [moved]).held, 0);
});
test("Important Dates distinguishes release, due date and time", () => {
  const items = parseImportantDates(
    "Assignment\tRelease date\tDue date\nAssignment 1\tJan 5 2027\tJan 12 2027 11:59 pm",
    0,
    semester(),
  );
  assert.equal(items.length, 1);
  assert.equal(items[0].assigned, "2027-01-05");
  assert.equal(items[0].date, "2027-01-12");
  assert.equal(items[0].time, "23:59");
});

test("calendar recurrence stays scoped to the course and skips cancelled events", async () => {
  const text = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:lecture",
    "SUMMARY:CS 101 Lecture",
    "DTSTART:20270104T140000Z",
    "DTEND:20270104T150000Z",
    "RRULE:FREQ=WEEKLY;COUNT=2",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:cancelled",
    "SUMMARY:CS 101 Lab",
    "DTSTART:20270105T140000Z",
    "DTEND:20270105T150000Z",
    "STATUS:CANCELLED",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const entries = await parseCalendar(text, "Mosaic", 0, semester());
  assert.deepEqual(
    entries.map((i) => [i.c, i.date, i.time, i.end]),
    [
      [0, monday, "09:00", "10:00"],
      [0, "2027-01-11", "09:00", "10:00"],
    ],
  );
  assert.equal(merge(semester(), [...entries, ...entries]).added, 2);
});

test("a later date replaces the suggestion, absence does not withdraw it, and dismissed reports do not recur", () => {
  const base = merge(semester(), [assignment]).data;
  const b = { ...assignment, date: "2027-01-15" };
  const c = { ...assignment, date: "2027-01-20" };
  const held = merge(base, [b]);
  assert.equal(held.changed, true);
  assert.equal(merge(held.data, []).changed, false);
  const latest = merge(held.data, [c]);
  assert.equal(latest.changed, true);
  assert.deepEqual(
    latest.data.conflicts.map((q) => q.incoming.date),
    [c.date],
  );
  assert.equal(merge(latest.data, [c]).changed, false);
  const dismissed = {
    ...latest.data,
    conflicts: [],
    items: [{ ...latest.data.items[0], ignoredChange: changeKey(c) }],
  };
  assert.equal(merge(dismissed, [c]).changed, false);
});
