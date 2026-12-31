import assert from "node:assert/strict";
import test from "node:test";
import { empty, type Data } from "@/app/model";
import {
  approveCompanion,
  stageCompanion,
  reviewKey,
} from "@/app/sync/companion-review";
import { ingestCompanion, type Report } from "@/app/sync/companion";
import { removeItems } from "@/app/sync/exclusions";
import { parsePage, discoverPage } from "../extension/parser.js";

const setup = (): Data => ({
  ...structuredClone(empty),
  autoCourses: true,
  school: "McMaster",
  term: "Winter",
  start: "2027-01-04",
  finish: "2027-04-30",
  zone: "America/Toronto",
});
const code = "COMPSCI 1DM3";
const report = (source: Report["source"], courses = [code]): Report => ({
  source,
  outcome: "partial",
  courses,
  items: [],
});
const failure = (source: Report["source"]): Report => ({
  source,
  outcome: "unavailable",
  items: [],
});
const slides = [200, 201].map((n) => ({
  course: code,
  title: "Slides",
  type: "Material",
  sourceId: "slides",
  url:
    "https://avenue.cllmcmaster.ca/d2l/le/content/100/viewContent/" +
    n +
    "/View",
}));
test("three failed checks cannot authorize onboarding", () => {
  const result = stageCompanion(
    setup(),
    ["Avenue", "Mosaic", "ChildsMath"].map((s) =>
      failure(s as Report["source"]),
    ),
  );
  assert.throws(() =>
    approveCompanion(result.data, result.data.companionDraft!.id, [], []),
  );
});
test("two useful sources can be approved without third source", () => {
  const result = stageCompanion(setup(), [report("Avenue"), report("Mosaic")]);
  const approved = approveCompanion(
    result.data,
    result.data.companionDraft!.id,
    [],
    [],
  );
  assert.deepEqual(approved.data.courses, [code]);
});
test("zero-unit courses require explicit server-side opt-in", () => {
  const staged = stageCompanion(setup(), [
    report("Avenue", [code, "WHMIS 1A00"]),
    report("Mosaic"),
    failure("ChildsMath"),
  ]);
  assert.deepEqual(
    approveCompanion(staged.data, staged.data.companionDraft!.id, [], []).data
      .courses,
    [code],
  );
});
test("same-title materials have independent selections, permanent IDs and exclusions", () => {
  const source: Report = { ...report("Avenue"), items: slides };
  const staged = stageCompanion(setup(), [
    source,
    report("Mosaic"),
    failure("ChildsMath"),
  ]);
  const rows = staged.data.companionDraft!.reports.find(
    (r) => r.source === "Avenue",
  )!.items;
  assert.equal(rows.length, 2);
  assert.notEqual(reviewKey(rows[0]), reviewKey(rows[1]));
  const approved = approveCompanion(
    staged.data,
    staged.data.companionDraft!.id,
    [],
    [],
  ).data;
  assert.equal(approved.items.length, 2);
  const removed = removeItems(approved, [approved.items[0].id]);
  const again = ingestCompanion(removed, [source]).data;
  assert.deepEqual(
    again.items.map((i) => i.id),
    [approved.items[1].id],
  );
});
test("parser does not silently truncate 399, 400 or 401 material rows", () => {
  const cfg = {
    start: "2027-01-04",
    finish: "2027-04-30",
    courses: [code],
    discover: true,
  };
  for (const count of [399, 400, 401]) {
    const page = {
      status: "visible",
      title: code + " Winter 2027",
      verifiedCourse: code,
      materials: Array.from({ length: count }, (_, i) => ({
        title: "Slides " + i,
        href:
          "https://avenue.cllmcmaster.ca/d2l/le/content/100/viewContent/" +
          (200 + i) +
          "/View",
      })),
    };
    assert.equal(parsePage(page, cfg, "Avenue").length, count);
  }
});
test("fresh semester scope rejects an old report even when dates match", async () => {
  const { initializeContract, assertScope } = await import(
    "@/app/sync/companion-contract"
  );
  const a = initializeContract(setup()),
    b = initializeContract(setup());
  assert.notEqual(a.semesterId, b.semesterId);
  assert.throws(() => assertScope(b, a), /semester changed/i);
});
test("batch accounting handles 401 rows, 17 courses, interruption and repeated acknowledgement", async () => {
  const { initializeContract } = await import("@/app/sync/companion-contract");
  const { acceptBatch } = await import("@/app/sync/companion-batches");
  const data = initializeContract(setup());
  const courses = Array.from(
    { length: 17 },
    (_, i) => "COMPSCI 1" + String.fromCharCode(65 + i) + "A3",
  );
  const rows = Array.from({ length: 401 }, (_, i) => ({
    ...slides[0],
    course: courses[0],
    sourceId: "s" + i,
    url:
      "https://avenue.cllmcmaster.ca/d2l/le/content/100/viewContent/" +
      (200 + i) +
      "/View",
  }));
  const common = {
    semesterId: data.semesterId!,
    syncConfigVersion: data.syncConfigVersion!,
    scanId: crypto.randomUUID(),
    source: "Avenue" as const,
    outcome: "partial" as const,
    coverage: { complete: false, reasons: ["timeout"], rows: 401, courses: 17 },
  };
  const first = {
    ...common,
    sequence: 0,
    final: false,
    items: rows.slice(0, 200),
    courses,
  };
  const a = acceptBatch(data, "device", first);
  assert.equal(a.receipt.pending, undefined);
  assert.deepEqual(acceptBatch(a.data, "device", first).receipt, a.receipt);
  const last = {
    ...common,
    sequence: 2,
    final: true,
    items: rows.slice(400),
    courses: [],
  };
  assert.throws(() => acceptBatch(a.data, "device", last), /sequence/i);
  const mid = acceptBatch(a.data, "device", {
    ...common,
    sequence: 1,
    final: false,
    items: rows.slice(200, 400),
    courses: [],
  });
  const end = acceptBatch(mid.data, "device", last);
  assert.equal(end.data.companionDraft!.reports[0].items.length, 401);
  assert.equal(end.data.companionDraft!.reports[0].courses!.length, 17);
  assert.equal(end.receipt.coverage!.complete, false);
  assert.throws(
    () => approveCompanion(end.data, end.data.companionDraft!.id, [], []),
    /at most 16/,
  );
  const chosen = approveCompanion(
    end.data,
    end.data.companionDraft!.id,
    [courses[16]],
    [],
  );
  assert.equal(chosen.data.courses.length, 16);
  assert.equal(chosen.data.items.length, 401);
  assert.deepEqual(acceptBatch(end.data, "device", last).receipt, end.receipt);
});

test("real extension envelopes respect both row and byte caps", async () => {
  const { makeBatches } = await import("../extension/batches.js");
  const { initializeContract } = await import("@/app/sync/companion-contract");
  const { acceptBatch } = await import("@/app/sync/companion-batches");
  for (const n of [399, 400, 401]) {
    let data: Data = initializeContract(setup());
    const rows = Array.from({ length: n }, (_, i) => ({
      ...slides[0],
      sourceId: "row" + i,
      url:
        "https://avenue.cllmcmaster.ca/d2l/le/content/100/viewContent/" +
        (200 + i) +
        "/View",
    }));
    const batches = makeBatches({ ...report("Avenue"), items: rows }, data, {
      complete: true,
      reasons: [],
      rows: n,
      courses: 1,
    });
    assert.equal(batches.length, n > 400 ? 2 : 1);
    for (const batch of batches) {
      assert.ok(batch.items.length <= 400);
      assert.ok(
        new TextEncoder().encode(JSON.stringify(batch)).length <= 450000,
      );
      data = acceptBatch(data, "device", batch).data;
    }
    assert.equal(data.companionDraft?.reports[0].items.length, n);
  }
  const rows = Array.from({ length: 401 }, (_, i) => ({
    ...slides[0],
    sourceId: "long" + i,
    url:
      "https://avenue.cllmcmaster.ca/d2l/le/content/100/viewContent/" +
      (200 + i) +
      "/View/" +
      "x".repeat(1700),
  }));
  const batches = makeBatches(
    { ...report("Avenue"), items: rows },
    initializeContract(setup()),
    { complete: true, reasons: [], rows: 401, courses: 1 },
  );
  assert.ok(batches.length >= 2);
  assert.ok(batches[0].items.length < 400);
  assert.equal(batches.flatMap((b) => b.items).length, 401);
  assert.ok(
    batches.every(
      (b) => new TextEncoder().encode(JSON.stringify(b)).length <= 450000,
    ),
  );
});

test("partial approval does not authorize later courses on failed or previously approved portals", async () => {
  const { initializeContract } = await import("@/app/sync/companion-contract");
  const { applyCompanionReport } = await import("@/app/sync/companion-review");
  const data = initializeContract(setup());
  const preview = stageCompanion(data, [
    report("Avenue"),
    report("Mosaic"),
    failure("ChildsMath"),
  ]).data;
  const approved = approveCompanion(
    preview,
    preview.companionDraft!.id,
    [],
    [],
  ).data;
  assert.deepEqual(approved.companionSources?.Avenue?.approvedCourses, [code]);
  assert.deepEqual(approved.companionSources?.ChildsMath?.approvedCourses, []);
  const assignment = {
    course: code,
    title: "Assignment 1",
    type: "Assignment",
    sourceId: "a1",
    date: "2027-01-22",
  };
  const next = applyCompanionReport(approved, {
    ...report("Avenue", [code, "WHMIS 1A00", "COMPSCI 1XC3"]),
    items: [assignment],
  }).data;
  assert.equal(next.items.length, 1);
  assert.deepEqual(next.courses, [code]);
  const child = applyCompanionReport(next, {
    ...report("ChildsMath"),
    items: [assignment],
  }).data;
  assert.equal(child.items.length, 1);
  assert.ok(
    child.companionDraft?.reports.find((r) => r.source === "ChildsMath")?.items
      .length,
  );
  const opted = approveCompanion(
    child,
    child.companionDraft!.id,
    ["COMPSCI 1XC3"],
    [],
    ["Avenue"],
    ["WHMIS 1A00"],
  );
  assert.ok(opted.data.courses.includes("WHMIS 1A00"));
  assert.ok(
    opted.data.companionDraft?.reports.find((r) => r.source === "ChildsMath"),
  );
});

test("conflicting due dates are visible and cannot be silently approved", async () => {
  const { initializeContract } = await import("@/app/sync/companion-contract");
  const { applyCompanionReport } = await import("@/app/sync/companion-review");
  const initial = initializeContract(setup());
  const staged = stageCompanion(initial, [report("Avenue")]).data;
  const approved = approveCompanion(
    staged,
    staged.companionDraft!.id,
    [],
    [],
  ).data;
  const row = {
    course: code,
    type: "Assignment",
    title: "Assignment 1",
    sourceId: "a1",
    date: "2027-01-22",
  };
  const result = applyCompanionReport(approved, {
    ...report("Avenue"),
    items: [row, { ...row, date: "2027-01-23" }],
  });
  assert.equal(result.data.items.length, 0);
  assert.equal(result.data.companionDraft!.reports[0].items.length, 2);
  assert.throws(
    () => approveCompanion(result.data, result.data.companionDraft!.id, [], []),
    /conflicting portal dates/i,
  );
});

test("an explicit Winter portal term is independent of a December planning start and device zone", async () => {
  const { initializeContract, portalStart } = await import(
    "@/app/sync/companion-contract"
  );
  const { termConfirmed } = await import("../extension/parser.js");
  const data = initializeContract({
    ...setup(),
    start: "2026-12-30",
    portalTerm: "2027 Winter",
    zone: "America/Vancouver",
  });
  const cfg = {
    start: data.start,
    finish: data.finish,
    portalStart: portalStart(data),
    zone: data.zone,
  };
  assert.equal(termConfirmed("2027 Winter", cfg), true);
  assert.equal(termConfirmed("2026 Fall", cfg), false);
});
