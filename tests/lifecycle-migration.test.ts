import assert from "node:assert/strict";
import test from "node:test";
import {
  mkdtemp,
  rm,
  readFile,
  writeFile,
  copyFile,
  mkdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";

test("11/12/16 migration preserves previous planner/legacy seat, pairings and unambiguous subscriptions", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lock-in-migration-"));
  const old = join(dir, "old");
  await mkdir(join(old, "meta"), { recursive: true });
  const journal = JSON.parse(
    await readFile("drizzle/meta/_journal.json", "utf8"),
  );
  journal.entries = journal.entries.slice(0, 4);
  await writeFile(join(old, "meta/_journal.json"), JSON.stringify(journal));
  for (const entry of journal.entries)
    await copyFile(
      "drizzle/" + entry.tag + ".sql",
      join(old, entry.tag + ".sql"),
    );
  const client = createClient({ url: "file:" + join(dir, "test.db") });
  try {
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: old });
    const sub = (endpoint: string) => ({
      endpoint,
      expirationTime: null,
      keys: { p256dh: "synthetic", auth: "synthetic" },
    });
    const planner = JSON.stringify({
      courses: ["CS 101"],
      logs: { "2027-01-04-0": { mins: 45 } },
      semesterId: "unchanged",
    });
    await client.batch(
      [
        {
          sql: "INSERT INTO semester(owner,payload,revision) VALUES(?,?,?)",
          args: ["owner", planner, 17],
        },
        {
          sql: "INSERT INTO members(id,handle,joined) VALUES(?,?,?)",
          args: ["owner", "owner", 1],
        },
        {
          sql: "INSERT INTO table_sessions(handle,session,room,course,day,started,elapsed,seen) VALUES(?,?,?,?,?,?,?,?)",
          args: ["owner", "legacy", "f:owner", 0, "2027-01-04", 0, 50000, 1],
        },
        ...[
          [
            "companion-devices:owner",
            JSON.stringify(["device-one", "device-two"]),
          ],
          [
            "push:owner",
            JSON.stringify([
              sub("https://fcm.googleapis.com/one"),
              sub("https://fcm.googleapis.com/duplicate"),
            ]),
          ],
          [
            "push:other",
            JSON.stringify([sub("https://fcm.googleapis.com/duplicate")]),
          ],
          ["semester-backup:owner", JSON.stringify({ prior: true })],
        ].map((args) => ({
          sql: "INSERT INTO private_state(id,value) VALUES(?,?)",
          args,
        })),
      ],
      "write",
    );
    await migrate(db, { migrationsFolder: "./drizzle" });
    const persisted = (
      await client.execute("SELECT payload,revision FROM semester")
    ).rows[0];
    assert.equal(persisted.payload, planner);
    assert.equal(persisted.revision, 17);
    const seat = (
      await client.execute(
        "SELECT semester_id,course_id,elapsed FROM table_sessions",
      )
    ).rows[0];
    assert.equal(seat.semester_id, null);
    assert.equal(seat.course_id, null);
    assert.equal(seat.elapsed, 50000);
    assert.equal(
      (await client.execute("SELECT * FROM companion_devices")).rows.length,
      2,
    );
    const push = (
      await client.execute("SELECT owner,endpoint FROM push_registrations")
    ).rows;
    assert.equal(push.length, 1);
    assert.equal(push[0].owner, "owner");
    assert.equal(push[0].endpoint, "https://fcm.googleapis.com/one");
    assert.equal(
      (
        await client.execute(
          "SELECT id FROM private_state WHERE id='semester-backup:owner'",
        )
      ).rows.length,
      1,
    );
  } finally {
    client.close();
    await rm(dir, { recursive: true, force: true });
  }
});
