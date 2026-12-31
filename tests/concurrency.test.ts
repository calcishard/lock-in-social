import assert from "node:assert/strict";
import test from "node:test";
import { newItem } from "@/app/model";
import { applyDelta, createDelta } from "@/app/planner/delta";
import { reconcile } from "@/app/planner/reconcile";
import { elapsedAt, transition } from "@/app/planner/solo-timer";
import { valid } from "@/app/planner/validation";
import { boundedJson } from "@/app/server/request-json";
import { monday, semester } from "./semester";

function plan() {
  const base = semester();
  base.items = [
    { ...newItem("Assignment", 0, monday), id: "a", title: "A" },
    { ...newItem("Assignment", 1, monday), id: "b", title: "B" },
  ];
  return base;
}
test("delta contains only changed items and round-trips", () => {
  const base = plan(),
    changed = structuredClone(base);
  changed.items[0].status = "Started";
  changed.logs[monday + "-0"] = { mins: 30, notes: "", reviewed: false };
  const patch = createDelta(base, changed);
  assert.deepEqual(
    patch.items.put.map((i) => i.id),
    ["a"],
  );
  assert.deepEqual(
    applyDelta(base, JSON.parse(JSON.stringify(patch))),
    changed,
  );
});
test("delta rejects attempts to change server-owned fields", () => {
  const base = plan();
  const patch = createDelta(base, base);
  assert.equal(
    applyDelta(base, {
      ...patch,
      settings: { earned: { fake: "yes" } },
    } as never),
    null,
  );
  assert.equal(
    applyDelta(base, {
      ...patch,
      logs: { put: JSON.parse('{"__proto__":{}}'), remove: [] },
    }),
    null,
  );
});
test("independent item and log edits merge without discarding either", () => {
  const base = plan(),
    draft = structuredClone(base),
    remote = structuredClone(base);
  draft.items[0].status = "Started";
  remote.items[1].title = "Updated B";
  remote.logs[monday + "-1"] = { mins: 20, notes: "", reviewed: true };
  remote.earned = { spark: monday };
  const merged = reconcile(base, draft, remote)!;
  assert.equal(merged.items[0].status, "Started");
  assert.equal(merged.items[1].title, "Updated B");
  assert.deepEqual(merged.logs, remote.logs);
  assert.deepEqual(merged.earned, remote.earned);
});
test("same item different fields merge; overlapping edits do not", () => {
  const base = plan(),
    draft = structuredClone(base),
    remote = structuredClone(base);
  draft.items[0].status = "Started";
  remote.items[0].title = "Remote";
  assert.equal(reconcile(base, draft, remote)?.items[0].title, "Remote");
  remote.items[0].status = "Completed";
  assert.equal(reconcile(base, draft, remote), null);
});
test("delete versus edit preserves conflict; distinct adds survive", () => {
  const base = plan(),
    draft = structuredClone(base),
    remote = structuredClone(base);
  draft.items.pop();
  remote.items[1].title = "Edited";
  assert.equal(reconcile(base, draft, remote), null);
  draft.items = [...base.items, { ...base.items[0], id: "c" }];
  remote.items.push({ ...base.items[1], id: "d" });
  assert.equal(reconcile(base, draft, remote)?.items.length, 4);
});
test("server timer transitions use authoritative time", () => {
  const a = { id: "x", c: 0, day: monday, start: 1000, elapsed: 0 };
  const paused = transition(a, "pause", 61000);
  assert.equal(elapsedAt(paused, 120000), 60000);
  assert.equal(transition(paused, "pause", 120000), paused);
  const resumed = transition(paused, "resume", 121000);
  assert.equal(elapsedAt(resumed, 181000), 120000);
});
test("reject duplicate IDs, malformed dates and excessive percentages", () => {
  const a = plan();
  assert.equal(valid(a), true);
  const duplicate = structuredClone(a);
  duplicate.items.push(duplicate.items[0]);
  assert.equal(valid(duplicate), false);
  a.items[0].weight = "101";
  assert.equal(valid(a), false);
  a.items[0].weight = "5";
  a.items[0].date = "2027-02-30";
  assert.equal(valid(a), false);
});
test("streaming JSON reader rejects oversized and malformed payloads", async () => {
  const request = (body: string) =>
    new Request("https://example.invalid", { method: "POST", body });
  assert.deepEqual(await boundedJson(request('{"x":1}'), 20), {
    ok: true,
    value: { x: 1 },
  });
  assert.deepEqual(await boundedJson(request('{"x":1}'), 2), {
    ok: false,
    status: 413,
  });
  assert.deepEqual(await boundedJson(request("{"), 20), {
    ok: false,
    status: 400,
  });
});

test("a stale second tab cannot approve a withdrawn deadline, but independent notes survive", () => {
  const base = plan();
  const old = base.items[0];
  const incoming = { ...old, date: "2027-01-15", external: "source-a" };
  base.conflicts = [{ oldId: old.id, incoming }];
  const draft = structuredClone(base);
  draft.items[0].date = incoming.date;
  draft.conflicts = [];
  const withdrawn = { ...base, conflicts: [] };
  assert.equal(reconcile(base, draft, withdrawn), null);
  const replacement = {
    ...base,
    conflicts: [
      { oldId: old.id, incoming: { ...incoming, date: "2027-01-22" } },
    ],
  };
  assert.equal(reconcile(base, draft, replacement), null);
  const withNote = structuredClone(base);
  withNote.items[0].notes = "Do not lose this note";
  const merged = reconcile(base, draft, withNote);
  assert.equal(merged?.items[0].date, incoming.date);
  assert.equal(merged?.items[0].notes, withNote.items[0].notes);
});
