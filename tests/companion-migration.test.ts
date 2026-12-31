import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { getDb, getClient } from "@/db";
import { semester as table } from "@/db/schema";
import { load, write } from "@/app/server/store";
import { acceptBatch } from "@/app/sync/companion-batches";
import { approveCompanion } from "@/app/sync/companion-review";
import { newItem } from "@/app/model";
import { semester } from "./semester";
test("legacy planner migration and same-date reset fence actual database writes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lock-in-contract-"));
  const old = process.env.TURSO_DATABASE_URL;
  process.env.TURSO_DATABASE_URL = "file:" + join(dir, "test.db");
  try {
    await migrate(getDb(), { migrationsFolder: "./drizzle" });
    const code = "COMPSCI 1DM3";
    const original = {
      ...semester(),
      courses: [code],
      names: [""],
      times: ["09:00"],
      courseIds: ["legacy-course-id"],
      autoCourses: true,
      companionReviewed: "2027-01-04/2027-04-30",
      blockedCourses: ["WHMIS 1A00"],
      items: [
        {
          ...newItem("Assignment", 0, "2027-01-04"),
          id: "permanent-legacy-item",
          source: "Avenue",
          external: "Avenue|0|companion-assignment1",
          title: "Assignment 1",
          date: "2027-01-22",
          time: "23:59",
          notes: "my notes",
          status: "Started",
          done: 42,
          weight: "5",
          score: "80",
          url: "https://example.org/my-notes",
          imported: true,
        },
      ],
    };
    await getDb()
      .insert(table)
      .values({
        owner: "legacy",
        revision: 8,
        payload: JSON.stringify(original),
      });
    const migrated = await load("legacy");
    assert.equal(migrated.revision, 9);
    assert.equal(
      (await load("legacy")).data.semesterId,
      migrated.data.semesterId,
    );
    assert.deepEqual(migrated.data.items, original.items);
    assert.deepEqual(migrated.data.courseIds, original.courseIds);
    assert.deepEqual(migrated.data.blockedCourses, original.blockedCourses);
    assert.deepEqual(migrated.data.companionSources?.Avenue?.approvedCourses, [
      code,
    ]);
    assert.equal(migrated.data.companionSources?.ChildsMath, undefined);
    const version = migrated.data.syncConfigVersion!;
    const note = {
      ...migrated.data,
      items: migrated.data.items.map((i) => ({ ...i, notes: "new note" })),
    };
    assert.ok(await write(migrated, note));
    const saved = await load("legacy");
    assert.equal(saved.data.syncConfigVersion, version);
    const base = {
      semesterId: saved.data.semesterId!,
      syncConfigVersion: version,
      scanId: crypto.randomUUID(),
      source: "Avenue" as const,
      outcome: "partial" as const,
      sequence: 0,
      final: true,
      coverage: { complete: true, reasons: [], rows: 1, courses: 1 },
      courses: [code],
      items: [
        {
          course: code,
          title: "Assignment 1",
          type: "Assignment",
          sourceId: "assignment1",
          date: "2027-01-22",
          time: "23:59",
        },
      ],
    };
    const accepted = acceptBatch(saved.data, "device", base);
    assert.ok(await write(saved, accepted.data));
    const updated = await load("legacy");
    assert.equal(updated.data.items.length, 1);
    const item = updated.data.items[0];
    assert.equal(item.id, "permanent-legacy-item");
    assert.equal(item.notes, "new note");
    assert.equal(item.status, "Started");
    assert.equal(item.done, 42);
    assert.equal(item.weight, "5");
    assert.equal(item.score, "80");
    assert.equal(item.url, "https://example.org/my-notes");
    assert.ok(item.providerRecordId);
    assert.deepEqual(item.providerAliases, [original.items[0].external]);
    // A newly readable previously unapproved source needs review.
    const child = acceptBatch(updated.data, "device", {
      ...base,
      syncConfigVersion: updated.data.syncConfigVersion!,
      scanId: crypto.randomUUID(),
      source: "ChildsMath",
    });
    assert.equal(child.data.items.length, 1);
    assert.equal(
      child.data.companionDraft!.reports.find((r) => r.source === "ChildsMath")!
        .items.length,
      1,
    );
    assert.ok(await write(updated, child.data));
    const beforeReset = await load("legacy");
    const reset = {
      ...semester(),
      courses: [],
      names: [],
      times: [],
      autoCourses: true,
    };
    assert.ok(
      await write(beforeReset, reset, undefined, {
        solo: undefined,
        newCourseIds: true,
      }),
    );
    const after = await load("legacy");
    assert.equal(after.data.start, beforeReset.data.start);
    assert.equal(after.data.finish, beforeReset.data.finish);
    assert.notEqual(after.data.semesterId, beforeReset.data.semesterId);
    assert.throws(
      () => acceptBatch(after.data, "device", base),
      /semester changed/,
    );
  } finally {
    if (old === undefined) delete process.env.TURSO_DATABASE_URL;
    else process.env.TURSO_DATABASE_URL = old;
    getClient().close();
    await rm(dir, { recursive: true, force: true });
  }
});
