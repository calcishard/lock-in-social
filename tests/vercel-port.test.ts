import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { and, eq } from "drizzle-orm";
import { getClient, getDb } from "../db";
import { members, semester } from "../db/schema";
import { batch, query } from "../db/sql";
import { isMcMasterEmail } from "../app/server/university-email";

test("university sign-in only accepts the exact McMaster email domain", () => {
  assert.ok(isMcMasterEmail("student@mcmaster.ca"));
  assert.ok(isMcMasterEmail("STUDENT@MCMASTER.CA"));
  for (const email of [
    "student@gmail.com",
    "fake@mcmaster.ca.example.com",
    "mcmaster.ca",
    "a@mcmaster.ca@evil.test",
    " @mcmaster.ca",
  ])
    assert.equal(isMcMasterEmail(email), false);
});
test("actual libSQL migrations, isolation, CAS and atomic batches", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lock-in-vercel-"));
  process.env.TURSO_DATABASE_URL = "file:" + join(dir, "test.db");
  try {
    await migrate(getDb(), { migrationsFolder: "./drizzle" });
    const db = getDb();
    await db.insert(members).values([
      { id: "user-a", handle: "alice", joined: 1 },
      { id: "user-b", handle: "bob", joined: 2 },
    ]);
    await db.insert(semester).values([
      { owner: "user-a", revision: 1, payload: "{}" },
      { owner: "user-b", revision: 1, payload: "{}" },
    ]);
    const results = await Promise.all(
      ["a", "b"].map((payload) =>
        db
          .update(semester)
          .set({ payload, revision: 2 })
          .where(and(eq(semester.owner, "user-a"), eq(semester.revision, 1)))
          .returning(),
      ),
    );
    assert.equal(results.flat().length, 1);
    assert.equal(
      (
        await db
          .select()
          .from(semester)
          .where(eq(semester.owner, "user-b"))
          .get()
      )?.revision,
      1,
    );
    assert.equal(
      await query(
        "SELECT handle FROM members WHERE id=?",
        "user-a",
      ).first<string>("handle"),
      "alice",
    );
    await assert.rejects(
      batch([
        query("INSERT INTO private_state VALUES(?,?)", "test", "1"),
        query("INSERT INTO private_state VALUES(?,?)", "test", "2"),
      ]),
    );
    assert.equal(
      await query("SELECT value FROM private_state WHERE id=?", "test").first(),
      null,
    );
    assert.equal(
      (
        await query(
          "UPDATE members SET bio=? WHERE id=?",
          "hello",
          "user-a",
        ).run()
      ).changes,
      1,
    );
    assert.equal(
      (await query("SELECT id FROM members").all()).results.length,
      2,
    );
  } finally {
    getClient().close();
    await rm(dir, { recursive: true, force: true });
  }
});
