import test from "node:test";
import assert from "node:assert/strict";
import { empty, type Data } from "@/app/model";
import { initializeContract } from "@/app/sync/companion-contract";
import { acceptBatch } from "@/app/sync/companion-batches";
import { type Report } from "@/app/sync/companion";
import { makeBatches } from "../extension/batches.js";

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
test("05 legacy scan snapshots are fenced without losing the latest correction", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  const { getDb, getClient } = await import("@/db");
  const { semester } = await import("@/db/schema");
  const { load } = await import("@/app/server/store");
  const dir = await mkdtemp(join(tmpdir(), "lock-in-legacy-scans-"));
  const old = process.env.TURSO_DATABASE_URL;
  process.env.TURSO_DATABASE_URL = "file:" + join(dir, "test.db");
  try {
    await migrate(getDb(), { migrationsFolder: "./drizzle" });
    const base = approved();
    const a = batches(base, report([assignment]))[0];
    const first = acceptBatch(base, "device-a", a);
    const b = batches(
      first.data,
      report([{ ...assignment, date: "2027-01-22" }]),
    )[0];
    const legacy = acceptBatch(first.data, "device-b", b).data;
    delete legacy.companionSources!.Avenue!.scanHistory;
    Reflect.deleteProperty(legacy, "companionReplayVersion");
    await getDb().insert(semester).values({
      owner: "legacy-scans",
      payload: JSON.stringify(legacy),
      revision: 8,
    });
    const migrated = await load("legacy-scans");
    assert.equal(migrated.data.semesterId, base.semesterId);
    assert.equal(migrated.data.syncConfigVersion, base.syncConfigVersion! + 1);
    assert.deepEqual(migrated.data.items, legacy.items);
    assert.deepEqual(
      migrated.data.conflicts,
      JSON.parse(JSON.stringify(legacy.conflicts)),
    );
    assert.throws(
      () => acceptBatch(migrated.data, "device-a", a),
      /sync configuration changed/,
    );
    assert.equal(acceptBatch(migrated.data, "device-b", b).changed, false);
    assert.equal((await load("legacy-scans")).revision, migrated.revision);
  } finally {
    if (old === undefined) delete process.env.TURSO_DATABASE_URL;
    else process.env.TURSO_DATABASE_URL = old;
    getClient().close();
    await rm(dir, { recursive: true, force: true });
  }
});
