import assert from "node:assert/strict";
import test from "node:test";
import { empty, type Data } from "@/app/model";
import { ingestCompanion, type Report } from "@/app/sync/companion";
import {
  approveCompanion,
  needsReview,
  reviewCourses,
  reviewKey,
  stageCompanion,
} from "@/app/sync/companion-review";
import { removeItems } from "@/app/sync/exclusions";
import { createDelta, applyDelta } from "@/app/planner/delta";
import { valid } from "@/app/planner/validation";

const start = "2027-01-01";
const finish = "2027-04-30";
const setup = (): Data => ({
  ...structuredClone(empty),
  autoCourses: true,
  school: "McMaster",
  term: "Winter",
  start,
  finish,
  zone: "America/Toronto",
});
const assignment = {
  course: "COMPSCI 1DM3",
  title: "Assignment 1",
  type: "Assignment",
  sourceId: "assignment1",
  date: "2027-01-22",
  time: "23:59",
};
const material = {
  course: "COMPSCI 1DM3",
  title: "Optional reading",
  type: "Material",
  sourceId: "reading",
  url: "https://avenue.cllmcmaster.ca/d2l/le/content/100/viewContent/200/View",
};
const mosaic: Report = {
  source: "Mosaic",
  outcome: "partial",
  courses: ["COMPSCI 1DM3", "WHMIS 1A00", "ENGINEER 1EE0"],
  items: [
    {
      course: "COMPSCI 1DM3",
      title: "Lecture C01",
      type: "Class",
      sourceId: "lecture1",
      date: "2027-01-05",
      time: "09:30",
      end: "10:20",
    },
  ],
};
const avenue: Report = {
  source: "Avenue",
  outcome: "partial",
  courses: ["COMPSCI 1DM3", "ENGINEER 1EE0"],
  items: [
    assignment,
    material,
    {
      ...assignment,
      course: "ENGINEER 1EE0",
      title: "Career reflection",
      sourceId: "career",
    },
  ],
};
const child: Report = {
  source: "ChildsMath",
  outcome: "partial",
  courses: ["COMPSCI 1DM3"],
  items: [{ ...assignment, title: "Assignment 2", sourceId: "assignment2" }],
};

test("initial scans stage valid records without adding courses or work; approval persists selections", () => {
  const initial = setup();
  assert.ok(needsReview(initial));
  const first = stageCompanion(initial, [mosaic]);
  assert.deepEqual(first.data.items, []);
  assert.deepEqual(first.data.courses, []);
  assert.equal(first.receipts[0].pending, 1);
  assert.ok(
    approveCompanion(
      first.data,
      first.data.companionDraft!.id,
      [],
      [],
    ).data.courses.includes("COMPSCI 1DM3"),
  );
  const second = stageCompanion(first.data, [child]);
  const final = stageCompanion(second.data, [avenue]);
  const draft = final.data.companionDraft!;
  assert.equal(draft.reports.length, 3);
  assert.deepEqual(reviewCourses(draft), [
    "COMPSCI 1DM3",
    "ENGINEER 1EE0",
    "WHMIS 1A00",
  ]);
  assert.deepEqual(final.data.courses, []);
  assert.deepEqual(final.data.items, []);
  assert.throws(() =>
    approveCompanion(final.data, first.data.companionDraft!.id, [], []),
  );
  const result = approveCompanion(
    final.data,
    draft.id,
    ["WHMIS 1A00", "ENGINEER 1EE0"],
    [
      reviewKey(
        draft.reports
          .find((r) => r.source === "Avenue")!
          .items.find((i) => i.title === material.title)!,
      ),
    ],
  );
  assert.ok(valid(result.data));
  assert.deepEqual(result.data.courses, ["COMPSCI 1DM3"]);
  assert.deepEqual(result.data.items.map((i) => i.title).sort(), [
    "Assignment 1",
    "Assignment 2",
    "Lecture C01",
  ]);
  assert.equal(result.data.companionDraft, undefined);
  assert.equal(needsReview(result.data), false);
  assert.deepEqual(
    ingestCompanion(result.data, [mosaic, avenue, child]).data.items,
    result.data.items,
  );
  const newer = ingestCompanion(result.data, [
    {
      ...avenue,
      items: [
        { ...assignment, title: "Assignment 3", sourceId: "assignment3" },
      ],
    },
  ]);
  assert.equal(newer.receipts[0].added, 1);
  assert.equal(newer.data.items.length, 4);
});

test("an excluded material stays deleted after rescan and date or source-ID changes", () => {
  const data = ingestCompanion(setup(), [mosaic, avenue]).data;
  assert.equal(needsReview(data), false); // older installations migrate without reimport
  const row = data.items.find((i) => i.title === material.title)!;
  const removed = removeItems(data, [row.id]);
  const patched = applyDelta(data, createDelta(data, removed))!;
  assert.ok(valid(patched));
  assert.equal(patched.items.length, data.items.length - 1);
  const again = ingestCompanion(patched, [
    { ...avenue, items: [{ ...material, sourceId: "new-id" }] },
  ]);
  assert.ok(!again.data.items.some((i) => i.title === material.title));
  assert.equal(again.receipts[0].added, 0);
});

test("review filters invalid records and retains last readable scan if authentication expires", () => {
  const initial = setup();
  const a = stageCompanion(initial, [
    {
      ...avenue,
      items: [
        material,
        { ...assignment, date: "2026-12-31" },
        { ...material, url: "https://untrusted.example" },
      ],
    },
  ]);
  assert.equal(a.data.companionDraft!.reports[0].items.length, 1);
  const b = stageCompanion(a.data, [
    { source: "Avenue", outcome: "sign_in", items: [] },
  ]);
  assert.equal(b.data.companionDraft!.reports[0].items.length, 1);
  assert.equal(b.changed, true);
  assert.equal(
    b.data.companionSources?.Avenue?.currentAttempt?.outcome,
    "sign_in",
  );
  assert.equal(
    b.data.companionSources?.Avenue?.lastUsable?.at,
    a.data.companionSources?.Avenue?.lastUsable?.at,
  );
});

test("confirmed material-only listings can use a course previously discovered on Mosaic", () => {
  const base = setup();
  const one = stageCompanion(base, [mosaic]);
  const two = stageCompanion(one.data, [
    { source: "Avenue", outcome: "partial", items: [material] },
    { source: "ChildsMath", outcome: "open_required", items: [] },
  ]);
  const result = approveCompanion(
    two.data,
    two.data.companionDraft!.id,
    ["WHMIS 1A00", "ENGINEER 1EE0"],
    [],
  );
  assert.ok(result.data.items.some((i) => i.title === material.title));
});

test("partial rescans retain unseen first-import items and replace observed changed deadlines", () => {
  const first = stageCompanion(setup(), [avenue]);
  const emptyScan = stageCompanion(first.data, [
    { source: "Avenue", outcome: "partial", items: [], courses: [] },
  ]);
  assert.equal(emptyScan.data.companionDraft!.reports[0].items.length, 3);
  assert.equal(emptyScan.receipts[0].pending, 3);
  assert.equal(emptyScan.receipts[0].skipped, 0);
  const updated = stageCompanion(emptyScan.data, [
    {
      source: "Avenue",
      outcome: "partial",
      items: [{ ...assignment, date: "2027-01-23" }],
    },
  ]);
  const rows = updated.data.companionDraft!.reports[0].items;
  assert.equal(rows.length, 3);
  assert.equal(
    rows.find(
      (r) =>
        r.course === assignment.course && r.sourceId === assignment.sourceId,
    )?.date,
    "2027-01-23",
  );
});

test("02 a later source can restore a globally excluded course without hollow approval", () => {
  const staged = stageCompanion(setup(), [avenue, mosaic]).data;
  const first = approveCompanion(
    staged,
    staged.companionDraft!.id,
    ["COMPSCI 1DM3"],
    [],
    ["Avenue"],
  ).data;
  assert.ok(first.blockedCourses?.includes("COMPSCI 1DM3"));
  const restored = approveCompanion(
    first,
    first.companionDraft!.id,
    [],
    [],
    ["Mosaic"],
  ).data;
  assert.ok(restored.courses.includes("COMPSCI 1DM3"));
  assert.ok(restored.items.some((i) => i.title === "Lecture C01"));
  assert.ok(!restored.blockedCourses?.includes("COMPSCI 1DM3"));
  assert.ok(
    restored.companionSources?.Mosaic?.approvedCourses.includes("COMPSCI 1DM3"),
  );
  assert.ok(
    !restored.companionSources?.Avenue?.approvedCourses.includes(
      "COMPSCI 1DM3",
    ),
  );
});

test("02 rescan retains an unselected source preview after another source excludes its course", () => {
  const original = stageCompanion(setup(), [avenue, mosaic]).data;
  const first = approveCompanion(
    original,
    original.companionDraft!.id,
    ["COMPSCI 1DM3"],
    [],
    ["Avenue"],
  ).data;
  const next = stageCompanion(first, [
    { source: "Mosaic", outcome: "partial", courses: [], items: [] },
  ]).data;
  assert.ok(
    next
      .companionDraft!.reports.find((r) => r.source === "Mosaic")
      ?.items.some((i) => i.course === "COMPSCI 1DM3"),
  );
  const restored = approveCompanion(
    next,
    next.companionDraft!.id,
    [],
    [],
    ["Mosaic"],
  ).data;
  assert.ok(restored.courses.includes("COMPSCI 1DM3"));
  assert.ok(restored.items.some((i) => i.title === "Lecture C01"));
});

test("02 explicitly selected archived course fails instead of recording a hollow approval", () => {
  const original = stageCompanion(setup(), [avenue, mosaic]).data;
  const first = approveCompanion(
    original,
    original.companionDraft!.id,
    [],
    [],
    ["Avenue"],
  ).data;
  const archived = {
    ...first,
    archivedCourses: [first.courses.indexOf("COMPSCI 1DM3")],
  };
  assert.throws(
    () =>
      approveCompanion(
        archived,
        archived.companionDraft!.id,
        [],
        [],
        ["Mosaic"],
      ),
    /archived/i,
  );
});
