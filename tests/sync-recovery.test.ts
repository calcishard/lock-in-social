import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { getClient, getDb } from "@/db";
import { load, write } from "@/app/server/store";
import { refresh } from "@/app/server/feeds";
import { ingestCompanion } from "@/app/sync/companion";
import { add, todayISO } from "@/app/dates";
import { semester } from "./semester";

test("companion and calendar retractions survive a real isolated libSQL reload", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lock-in-recovery-"));
  const url = process.env.TURSO_DATABASE_URL;
  const previousFetch = globalThis.fetch;
  process.env.TURSO_DATABASE_URL = "file:" + join(dir, "test.db");
  try {
    await migrate(getDb(), { migrationsFolder: "./drizzle" });
    const start = todayISO("America/Toronto");
    const term = {
      ...semester(),
      courses: ["COMPSCI 1DM3"],
      names: [""],
      times: ["09:00"],
      start,
      finish: add(start, 100),
    };
    const a = add(start, 12),
      b = add(start, 19);
    const companion = "companion-test";
    assert.ok(await write(await load(companion), structuredClone(term)));
    async function importCompanion(date: string) {
      const previous = await load(companion);
      const result = ingestCompanion(previous.data, [
        {
          source: "Avenue",
          outcome: "partial",
          items: [
            {
              course: term.courses[0],
              type: "Assignment",
              title: "Assignment 1",
              sourceId: "example",
              assigned: start,
              date,
              time: "23:59",
            },
          ],
        },
      ]);
      if (result.changed) assert.ok(await write(previous, result.data));
      return load(companion);
    }
    await importCompanion(a);
    const pending = await importCompanion(b);
    assert.equal(pending.data.conflicts?.[0].incoming.date, b);
    const restored = await importCompanion(a);
    assert.deepEqual(restored.data.conflicts, []);
    assert.equal(restored.data.items[0].date, a);
    assert.equal(restored.revision, pending.revision + 1);
    assert.equal((await importCompanion(a)).revision, restored.revision);

    const calendar = "calendar-test";
    assert.ok(await write(await load(calendar), structuredClone(term)));
    let date = a;
    globalThis.fetch = async () =>
      new Response(
        [
          "BEGIN:VCALENDAR",
          "VERSION:2.0",
          "BEGIN:VEVENT",
          "UID:assignment1",
          "SUMMARY:COMPSCI 1DM3 Assignment 1 due",
          "DTSTART:" + date.replaceAll("-", "") + "T120000",
          "DTEND:" + date.replaceAll("-", "") + "T130000",
          "END:VEVENT",
          "END:VCALENDAR",
        ].join("\r\n"),
      );
    await refresh(
      calendar,
      "Avenue",
      "https://avenue.mcmaster.ca/calendar/fixture",
      true,
    );
    date = b;
    await refresh(calendar, "Avenue", undefined, true);
    const held = await load(calendar);
    assert.equal(held.data.conflicts?.[0].incoming.date, b);
    date = a;
    const receipt = await refresh(calendar, "Avenue", undefined, true);
    assert.deepEqual(
      [receipt?.added, receipt?.updated, receipt?.held],
      [0, 0, 0],
    );
    const cleared = await load(calendar);
    assert.deepEqual(cleared.data.conflicts, []);
    assert.equal(cleared.revision, held.revision + 1);
    await refresh(calendar, "Avenue", undefined, true);
    assert.equal((await load(calendar)).revision, cleared.revision);
  } finally {
    globalThis.fetch = previousFetch;
    if (url === undefined) delete process.env.TURSO_DATABASE_URL;
    else process.env.TURSO_DATABASE_URL = url;
    getClient().close();
    await rm(dir, { recursive: true, force: true });
  }
});
