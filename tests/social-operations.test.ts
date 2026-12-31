import assert from "node:assert/strict";
import test, { after } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { getClient, getDb } from "@/db";
import { query } from "@/db/sql";
import { load, write, keep, type Member } from "@/app/server/store";
import {
  backfillSocialSummaries,
  summarize,
  weeklyMinutes,
} from "@/app/server/social-summary";
import { readSocial, readSocialProfile } from "@/app/server/social-roster";
import { semester } from "./semester";

const dir = await mkdtemp(join(tmpdir(), "lock-in-social-ops-"));
process.env.TURSO_DATABASE_URL = "file:" + join(dir, "test.db");
await migrate(getDb(), { migrationsFolder: "./drizzle" });
after(async () => {
  getClient().close();
  await rm(dir, { recursive: true, force: true });
});
async function member(handle: string) {
  await query(
    "INSERT INTO members(id,handle,joined,share,ranked) VALUES(?,?,?,1,1)",
    handle,
    handle,
    Date.now(),
  ).run();
  return (await query(
    "SELECT * FROM members WHERE id=?",
    handle,
  ).first<Member>())!;
}
test("15 roster requests are constant at 0, 10 and 50 friends, and 100 is paginated", async () => {
  const self = await member("viewer");
  const client = getClient();
  let calls = 0,
    rows = 0,
    bytes = 0;
  const statements: string[] = [];
  const original = client.execute.bind(client);
  client.execute = async (statement) => {
    calls++;
    statements.push(typeof statement === "string" ? statement : statement.sql);
    const result = await original(statement);
    rows += result.rows.length;
    bytes += Buffer.byteLength(JSON.stringify(result.rows));
    return result;
  };
  const measurements = [];
  try {
    let count = 0;
    for (const n of [0, 10, 50, 100]) {
      for (; count < n; count++) {
        const handle = "friend_" + String(count).padStart(3, "0");
        await member(handle);
        await query(
          "INSERT INTO edges(pair,a,b,sender,state,changed) VALUES(?,?,?,?,?,?)",
          handle + ":viewer",
          handle,
          "viewer",
          "viewer",
          "accepted",
          1,
        ).run();
        // A deliberately large private planner proves roster reads never load it.
        const data = semester();
        data.logs["2027-01-04-0"] = {
          mins: 60,
          reviewed: false,
          notes: "PRIVATE_" + "x".repeat(8000),
        };
        assert.ok(await write(await load(handle), data));
      }
      calls = rows = bytes = 0;
      statements.length = 0;
      const start = performance.now();
      const result = await readSocial(self, null);
      assert.ok(result);
      assert.equal(result.friends.length, Math.min(n, 50));
      assert.equal(
        statements.some((s) => /\bFROM\s+["`]?semester\b/i.test(s)),
        false,
      );
      assert.ok(!JSON.stringify(result).includes("PRIVATE_"));
      measurements.push({
        friends: n,
        calls,
        rows,
        dbResultBytes: bytes,
        responseBytes: Buffer.byteLength(JSON.stringify(result)),
        ms: Math.round((performance.now() - start) * 100) / 100,
      });
      if (n === 100) {
        assert.ok(result.nextCursor);
        const page = await readSocial(self, result.nextCursor);
        assert.equal(page?.friends.length, 50);
        assert.equal(page?.nextCursor, null);
        assert.equal(
          new Set([...result.friends, ...page!.friends].map((f) => f.handle))
            .size,
          100,
        );
      }
    }
    assert.equal(new Set(measurements.map((m) => m.calls)).size, 1);
    calls = 0;
    const badges = await readSocial(self, null, true);
    assert.equal(badges?.friends.length, 0);
    assert.ok(calls < measurements[0].calls);
    console.log(
      "SOCIAL LOAD",
      JSON.stringify(measurements),
      "summary calls",
      calls,
    );
  } finally {
    client.execute = original;
  }
});
test("15 current privacy, block, appearance and local week rollover apply without a planner reload", async () => {
  const self = await member("privacy_viewer"),
    other = await member("privacy_friend");
  await query(
    "INSERT INTO edges(pair,a,b,sender,state,changed) VALUES(?,?,?,?,?,?)",
    "privacy_friend:privacy_viewer",
    other.handle,
    self.handle,
    self.handle,
    "accepted",
    1,
  ).run();
  const data = semester();
  data.zone = "America/Toronto";
  data.logs["2027-01-03-0"] = { mins: 300, reviewed: false, notes: "private" };
  data.logs["2027-01-04-0"] = { mins: 50, reviewed: false, notes: "private" };
  const summary = summarize(data, new Date("2027-01-03T23:00:00Z"));
  assert.equal(weeklyMinutes(summary, new Date("2027-01-04T04:59:00Z")), 240);
  assert.equal(weeklyMinutes(summary, new Date("2027-01-04T05:00:00Z")), 50);
  assert.ok(await write(await load(other.id), data));
  await query(
    "UPDATE social_summary SET payload=? WHERE owner=?",
    JSON.stringify(summary),
    other.id,
  ).run();
  await query(
    "UPDATE members SET live=? WHERE id=?",
    Date.now() + 100000,
    other.id,
  ).run();
  assert.equal(
    (
      await readSocialProfile(
        self,
        other.handle,
        Date.parse("2027-01-04T05:00:00Z"),
      )
    )?.weekly,
    50,
  );
  await keep("appearance:" + other.id, {
    theme: "Ocean",
    position: 48,
    revision: 1,
    avatar: null,
    banner: null,
  });
  assert.equal(
    (await readSocial(self, null))?.friends[0].appearance.theme,
    "Ocean",
  );
  await query("UPDATE members SET share=0,ranked=0 WHERE id=?", other.id).run();
  assert.equal((await readSocialProfile(self, other.handle))?.weekly, null);
  assert.equal((await readSocial(self, null))?.friends[0].live, false);
  await query(
    "UPDATE edges SET state='blocked',sender=? WHERE pair=?",
    other.handle,
    "privacy_friend:privacy_viewer",
  ).run();
  assert.equal(await readSocialProfile(self, other.handle), null);
  assert.deepEqual((await readSocial(self, null))?.friends, []);
});
test("15 summaries are fenced on failed saves and backfilled without touching private records", async () => {
  const self = await member("migration_user");
  const d = semester();
  d.logs["2027-01-04-0"] = { mins: 30, reviewed: true, notes: "private" };
  const original = await load(self.id);
  assert.ok(await write(original, d));
  const first = await query(
    "SELECT payload FROM social_summary WHERE owner=?",
    self.id,
  ).first<string>("payload");
  assert.ok(first && !first.includes("private"));
  assert.equal(await write(original, semester()), undefined);
  assert.equal(
    await query(
      "SELECT payload FROM social_summary WHERE owner=?",
      self.id,
    ).first<string>("payload"),
    first,
  );
  const saved = await load(self.id);
  await query("DELETE FROM social_summary WHERE owner=?", self.id).run();
  await backfillSocialSummaries();
  assert.equal(
    await query(
      "SELECT revision FROM social_summary WHERE owner=?",
      self.id,
    ).first<number>("revision"),
    saved.revision,
  );
  assert.deepEqual(await load(self.id), saved);
});
