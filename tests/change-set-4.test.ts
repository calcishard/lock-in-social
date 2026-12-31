import assert from "node:assert/strict";
import test, { after } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { getClient, getDb } from "@/db";
import { query } from "@/db/sql";
import { load, write, keep, secret } from "@/app/server/store";
import type { Seat } from "@/app/server/room-lifecycle";
import { semester } from "./semester";
import { bindAccount, deviceKey } from "@/app/client";

const dir = await mkdtemp(join(tmpdir(), "lock-in-lifecycle-"));
process.env.TURSO_DATABASE_URL = "file:" + join(dir, "test.db");
await migrate(getDb(), { migrationsFolder: "./drizzle" });
after(async () => {
  getClient().close();
  await rm(dir, { recursive: true, force: true });
});
async function account(id: string) {
  await query(
    "INSERT INTO members(id,handle,joined) VALUES(?,?,?)",
    id,
    id,
    Date.now(),
  ).run();
  assert.ok(await write(await load(id), semester()));
  return load(id);
}

test("11 reset cannot displace backup or reset while a recoverable room seat exists", async () => {
  const old = await account("reset");
  await keep("semester-backup:reset", { revision: 0, data: "prior" });
  await query(
    "INSERT INTO table_sessions(handle,session,room,course,day,started,elapsed,seen) VALUES(?,?,?,?,?,?,?,?)",
    "reset",
    "old",
    "f:reset",
    0,
    "2027-01-05",
    0,
    120000,
    1,
  ).run();
  const result = await write(old, semester(), undefined, {
    solo: undefined,
    newCourseIds: true,
  });
  assert.equal(result, undefined);
  assert.deepEqual(await secret("semester-backup:reset"), {
    revision: 0,
    data: "prior",
  });
  assert.equal((await load("reset")).data.semesterId, old.data.semesterId);
});

test("11 saved course code cannot be overwritten at an existing position", async () => {
  const old = await account("replace");
  const data = structuredClone(old.data);
  data.logs["2027-01-05-0"] = { mins: 60, reviewed: false, notes: "old" };
  assert.ok(await write(old, data));
  const saved = await load("replace");
  const replacement = structuredClone(saved.data);
  replacement.courses[0] = "OTHER 300";
  await assert.rejects(write(saved, replacement), /course code/i);
  assert.equal((await load("replace")).data.courses[0], "CS 101");
});

test("11 stable seat columns exist and stale semester starts are rejected", async () => {
  const old = await account("race");
  const columns = (
    await query("PRAGMA table_info(table_sessions)").all<{ name: string }>()
  ).results.map((x) => x.name);
  assert.ok(columns.includes("semester_id"));
  assert.ok(columns.includes("course_id"));
  const { startRoomSeat, finishRoomSeat } = await import(
    "@/app/server/room-lifecycle"
  );
  assert.ok(await startRoomSeat(old, "race", "f:race", 0, Date.now() - 120000));
  assert.equal(
    await write(await load("race"), semester(), undefined, {
      solo: undefined,
      newCourseIds: true,
    }),
    undefined,
  );
  const seat = await query(
    "SELECT * FROM table_sessions WHERE handle=?",
    "race",
  ).first<Seat>();
  assert.ok(seat);
  const results = await Promise.all([
    finishRoomSeat("race", seat, Date.now()),
    finishRoomSeat("race", seat, Date.now()),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
  const saved = await load("race");
  assert.ok(Object.values(saved.data.logs).some((x) => x.mins > 0));
  assert.ok(
    await write(saved, semester(), undefined, {
      solo: undefined,
      newCourseIds: true,
    }),
  );
  assert.equal(
    await startRoomSeat(saved, "race", "f:race", 0, Date.now()),
    false,
  );
});

test("12 revoked token cannot commit an already prepared planner write", async () => {
  const old = await account("pairing");
  const { pairDevice, scanContext, revokeDevices } = await import(
    "@/app/server/companion-devices"
  );
  const device = crypto.randomUUID();
  await pairDevice("pairing", device);
  const context = await scanContext("pairing", device, old.data.semesterId!);
  assert.ok(context);
  await revokeDevices("pairing");
  assert.equal(
    await write(old, structuredClone(old.data), undefined, {
      solo: undefined,
      device: { id: device, token: context.token },
    }),
    undefined,
  );
  assert.equal(
    await scanContext("pairing", device, old.data.semesterId!),
    null,
  );
});

test("16 namespace is account-specific even for reused handles", () => {
  bindAccount("same", "opaque-A");
  const a = deviceKey("pins");
  bindAccount("same", "opaque-B");
  assert.notEqual(a, deviceKey("pins"));
});

test("16 deletion persists pending state through photo outage, blocks writes and retries", async () => {
  const old = await account("deleting");
  await keep("appearance:deleting", { avatar: "old.jpg" });
  const { deleteAccount, deletionState } = await import(
    "@/app/server/account-deletion"
  );
  const first = await deleteAccount("deleting", "deleting", null);
  assert.equal(first.phase, "photos");
  assert.equal((await deletionState("deleting"))?.phase, "photos");
  assert.equal(await write(old, structuredClone(old.data)), undefined);
  const deleted: string[] = [];
  const fake = {
    list: async () => ({
      objects: deleted.length ? [] : [{ key: "profile/deleting/old.jpg" }],
      truncated: false,
    }),
    delete: async (keys: string[]) => {
      deleted.push(...keys);
    },
  };
  const done = await deleteAccount("deleting", "deleting", fake);
  assert.equal(done.phase, "complete");
  assert.deepEqual(deleted, ["profile/deleting/old.jpg"]);
  assert.equal(
    await query("SELECT id FROM members WHERE id=?", "deleting").first(),
    null,
  );
  assert.equal(
    (await deleteAccount("deleting", "deleting", fake)).phase,
    "complete",
  );
});

test("16 per-account push registration and permanent endpoint rejection", async () => {
  await account("push-a");
  await account("push-b");
  const { registerPush, pushRegistered, removePush } = await import(
    "@/app/server/push"
  );
  const sub = {
    endpoint: "https://fcm.googleapis.com/fcm/send/synthetic",
    expirationTime: null,
    keys: { p256dh: "test", auth: "test" },
  };
  await registerPush("push-a", sub);
  assert.equal(await pushRegistered("push-a", sub.endpoint), true);
  assert.equal(await pushRegistered("push-b", sub.endpoint), false);
  await registerPush("push-b", sub);
  assert.equal(await pushRegistered("push-a", sub.endpoint), false);
  await removePush("push-a", sub.endpoint);
  assert.equal(await pushRegistered("push-b", sub.endpoint), true);
});

test("11 simultaneous reset and room entry have exactly one winner; paused and expired seats still block", async () => {
  const { startRoomSeat, finishRoomSeat } = await import(
    "@/app/server/room-lifecycle"
  );
  const { keepTerm } = await import("@/app/server/store");
  for (const [n, reverse] of [false, true, false, true].entries()) {
    const id = "race-" + n,
      original = await account(id),
      oldScope = original.data.semesterId!;
    await keep("feeds:" + id, { Avenue: { url: "fixture" } });
    await keep("rooms:" + id, { room: "fixture" });
    const reset = () =>
      write(original, semester(), undefined, {
        solo: undefined,
        newCourseIds: true,
      });
    const join = () => startRoomSeat(original, id, "f:" + id, 0, Date.now());
    const results = await Promise.all(
      reverse ? [reset(), join()] : [join(), reset()],
    );
    assert.equal(results.filter(Boolean).length, 1);
    let seat = await query(
      "SELECT * FROM table_sessions WHERE handle=?",
      id,
    ).first<Seat>();
    if (seat) {
      await query(
        "UPDATE table_sessions SET started=0,elapsed=240000,seen=1 WHERE handle=?",
        id,
      ).run();
      assert.equal(await reset(), undefined);
      seat = await query(
        "SELECT * FROM table_sessions WHERE handle=?",
        id,
      ).first<Seat>();
      assert.ok(seat);
      assert.ok(await finishRoomSeat(id, seat, Date.now()));
      assert.ok(
        await write(await load(id), semester(), undefined, {
          solo: undefined,
          newCourseIds: true,
        }),
      );
    }
    assert.notEqual((await load(id)).data.semesterId, oldScope);
    assert.equal(await secret("feeds:" + id), null);
    assert.equal(await secret("rooms:" + id), null);
    assert.equal(await keepTerm(id, "feeds", { stale: true }, oldScope), false);
    assert.equal(
      await query("SELECT * FROM table_sessions WHERE handle=?", id).first(),
      null,
    );
  }
});

test("11 title edit and archived replacement preserve stable identity and existing history", async () => {
  const old = await account("archive");
  const edited = structuredClone(old.data);
  edited.names[0] = "New display name";
  edited.logs["2027-01-05-0"] = {
    mins: 60,
    reviewed: false,
    notes: "original",
  };
  assert.ok(await write(old, edited));
  const saved = await load("archive");
  const next = structuredClone(saved.data);
  next.archivedCourses = [0];
  next.courses.push("OTHER 300");
  next.names.push("Replacement");
  next.times.push("12:00");
  assert.ok(await write(saved, next));
  const result = (await load("archive")).data;
  assert.equal(result.courseIds![0], old.data.courseIds![0]);
  assert.notEqual(result.courseIds!.at(-1), result.courseIds![0]);
  assert.equal(result.logs["2027-01-05-0"].mins, 60);
  assert.ok(result.excluded?.includes(0));
  assert.ok(result.blockedCourses?.includes("CS 101"));
  const { startRoomSeat } = await import("@/app/server/room-lifecycle");
  assert.equal(
    await startRoomSeat(
      await load("archive"),
      "archive",
      "f:archive",
      0,
      Date.now(),
    ),
    false,
  );
});

test("12 two devices revoked atomically; term reset invalidates a previous scan", async () => {
  const old = await account("two-pairs");
  const {
    pairDevice,
    scanContext,
    authorizedScan,
    revokeDevices,
    deviceCount,
  } = await import("@/app/server/companion-devices");
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  await Promise.all(ids.map((id) => pairDevice("two-pairs", id)));
  assert.equal(await deviceCount("two-pairs"), 2);
  const contexts = await Promise.all(
    ids.map((id) => scanContext("two-pairs", id, old.data.semesterId!)),
  );
  assert.ok(contexts.every(Boolean));
  assert.ok(
    await write(old, semester(), undefined, {
      solo: undefined,
      newCourseIds: true,
    }),
  );
  const newScope = (await load("two-pairs")).data.semesterId!;
  assert.equal(
    await authorizedScan("two-pairs", ids[0], contexts[0]!.token, newScope),
    false,
  );
  await revokeDevices("two-pairs");
  assert.equal(await deviceCount("two-pairs"), 0);
  assert.deepEqual(
    await Promise.all(ids.map((id) => scanContext("two-pairs", id, newScope))),
    [null, null],
  );
});

test("16 deletion database failure rolls back; retry transfers groups and waits for photo writes", async () => {
  const old = await account("owner-delete");
  await account("remaining");
  await query(
    "INSERT INTO study_groups(id,title,host,created) VALUES(?,?,?,?)",
    "group-delete",
    "Study",
    "owner-delete",
    1,
  ).run();
  await query(
    "INSERT INTO group_seats(team,handle,status,changed) VALUES(?,?,?,?)",
    "group-delete",
    "owner-delete",
    "joined",
    1,
  ).run();
  await query(
    "INSERT INTO group_seats(team,handle,status,changed) VALUES(?,?,?,?)",
    "group-delete",
    "remaining",
    "joined",
    2,
  ).run();
  await query(
    "INSERT INTO photo_writes(owner,operation,expires) VALUES(?,?,?)",
    "owner-delete",
    "lease",
    Date.now() + 30000,
  ).run();
  await keep("semester-backup:owner-delete", { saved: true });
  await query(
    "CREATE TRIGGER fail_deletion BEFORE DELETE ON members WHEN OLD.id='owner-delete' BEGIN SELECT RAISE(ABORT,'synthetic rollback'); END",
  ).run();
  const { deleteAccount, deletionState } = await import(
    "@/app/server/account-deletion"
  );
  const bucket = {
    list: async () => ({ objects: [], truncated: false }),
    delete: async () => {},
  };
  try {
    await assert.rejects(deleteAccount("owner-delete", "owner-delete", bucket));
  } finally {
    await query("DROP TRIGGER fail_deletion").run();
  }
  assert.equal(await deletionState("owner-delete"), null);
  assert.equal((await load("owner-delete")).revision, old.revision);
  assert.equal((await secret("semester-backup:owner-delete")) !== null, true);
  assert.equal(
    (await deleteAccount("owner-delete", "owner-delete", bucket)).phase,
    "photos",
  );
  assert.equal(
    await query(
      "SELECT host FROM study_groups WHERE id=?",
      "group-delete",
    ).first("host"),
    "remaining",
  );
  assert.equal(await secret("semester-backup:owner-delete"), null);
  await query("DELETE FROM photo_writes WHERE owner=?", "owner-delete").run();
  assert.equal(
    (await deleteAccount("owner-delete", "owner-delete", bucket)).phase,
    "complete",
  );
  await account("no-photos");
  assert.equal(
    (await deleteAccount("no-photos", "no-photos", null)).phase,
    "complete",
  );
});

test("16 push rejection removes only permanent endpoints; save completion is independent of delivery", async () => {
  const { registerPush, pushRegistered, send, deferPush } = await import(
    "@/app/server/push"
  );
  const old = await account("push-failure");
  const key = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const keys = {
    p256dh: Buffer.from(
      await crypto.subtle.exportKey("raw", key.publicKey),
    ).toString("base64url"),
    auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString(
      "base64url",
    ),
  };
  const permanent = "https://fcm.googleapis.com/fcm/send/permanent";
  const temporary = "https://fcm.googleapis.com/fcm/send/temporary";
  await registerPush("push-failure", {
    endpoint: permanent,
    expirationTime: null,
    keys,
  });
  await registerPush("push-failure", {
    endpoint: temporary,
    expirationTime: null,
    keys,
  });
  const originalFetch = globalThis.fetch,
    oldOrigin = process.env.LOCK_IN_ORIGIN;
  process.env.LOCK_IN_ORIGIN = "https://lock-in.example.invalid";
  globalThis.fetch = async (input) =>
    String(input) === permanent
      ? new Response(null, { status: 410 })
      : Promise.reject(Error("provider offline"));
  try {
    const data = structuredClone(old.data);
    data.names[0] = "Saved while push is offline";
    assert.ok(await write(old, data));
    let job: (() => Promise<void>) | undefined;
    deferPush("push-failure", "medal", (next) => {
      job = next;
    });
    assert.equal(
      (await load("push-failure")).data.names[0],
      "Saved while push is offline",
    );
    assert.ok(job);
    await job!();
    assert.equal(await pushRegistered("push-failure", permanent), false);
    assert.equal(await pushRegistered("push-failure", temporary), true);
    assert.doesNotThrow(() =>
      deferPush("push-failure", "medal", () => {
        throw Error("no execution context");
      }),
    );
    assert.equal(await send("push-failure", "medal"), 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldOrigin === undefined) delete process.env.LOCK_IN_ORIGIN;
    else process.env.LOCK_IN_ORIGIN = oldOrigin;
  }
});

test("11 seat insertion checks membership at commit and allows sync-excluded courses", async () => {
  const { startRoomSeat } = await import("@/app/server/room-lifecycle");
  const old = await account("seat-race");
  const host = await account("seat-host");
  assert.ok(
    await startRoomSeat(host, "seat-host", "f:seat-host", 0, Date.now()),
  );
  await query(
    "INSERT INTO edges(pair,a,b,sender,state,changed) VALUES(?,?,?,?,?,?)",
    "seat-host:seat-race",
    "seat-host",
    "seat-race",
    "seat-host",
    "accepted",
    Date.now(),
  ).run();
  await query("DELETE FROM edges WHERE pair=?", "seat-host:seat-race").run();
  assert.equal(
    await startRoomSeat(old, "seat-race", "f:seat-host", 0, Date.now()),
    false,
  );
  await query(
    "INSERT INTO study_groups(id,title,host,created) VALUES(?,?,?,?)",
    "seat-group",
    "Group",
    "seat-host",
    Date.now(),
  ).run();
  await query(
    "INSERT INTO group_seats(team,handle,status,changed) VALUES(?,?,?,?)",
    "seat-group",
    "seat-race",
    "invited",
    Date.now(),
  ).run();
  assert.equal(
    await startRoomSeat(old, "seat-race", "g:seat-group", 0, Date.now()),
    false,
  );
  const excluded = { ...old.data, excluded: [0] };
  assert.ok(await write(old, excluded));
  const fresh = await load("seat-race");
  assert.ok(
    await startRoomSeat(fresh, "seat-race", "f:seat-race", 0, Date.now()),
  );
});

test("11 reset scope rejects stale revisions and previous terms without replacing backups", async () => {
  const old = await account("expected-reset");
  const { resetSemester } = await import("@/app/server/store");
  await keep("semester-backup:expected-reset", { prior: true });
  const scope = { semesterId: old.data.semesterId!, revision: old.revision };
  assert.ok(await write(old, { ...old.data, goal: 90 }));
  const fresh = await load(old.owner);
  assert.equal(await resetSemester(fresh, semester(), scope), undefined);
  assert.deepEqual(await secret("semester-backup:expected-reset"), {
    prior: true,
  });
  assert.ok(
    await resetSemester(fresh, semester(), {
      semesterId: fresh.data.semesterId!,
      revision: fresh.revision,
    }),
  );
  const next = await load(old.owner);
  assert.notEqual(next.data.semesterId, scope.semesterId);
  assert.equal(
    await resetSemester(next, semester(), {
      semesterId: scope.semesterId,
      revision: next.revision,
    }),
    undefined,
  );
});

test("16 stale social mutations cannot recreate deleted identities or claim reused handles", async () => {
  const { mutateFriend, createStudyGroup, mutateGroup } = await import(
    "@/app/server/social-mutations"
  );
  const { deleteAccount } = await import("@/app/server/account-deletion");
  const first = { id: "social-old", handle: "social-old" },
    other = { id: "social-new", handle: "social-new" };
  await account(first.id);
  await account(other.id);
  assert.equal((await mutateFriend(first, other, "request", 1)).changes, 1);
  assert.equal((await mutateFriend(other, first, "accept", 2)).changes, 1);
  assert.equal(await createStudyGroup(other, "race-group", "Test", 3), true);
  assert.equal(
    (
      await mutateGroup(
        other,
        { id: "race-group", host: other.handle },
        "invite",
        4,
        first,
      )
    ).changes,
    1,
  );
  assert.equal(
    (
      await mutateGroup(
        first,
        { id: "race-group", host: other.handle },
        "join",
        5,
      )
    ).changes,
    1,
  );
  await deleteAccount(first.id, first.handle, null);
  assert.equal((await mutateFriend(first, other, "request", 6)).changes, 0);
  assert.equal((await mutateFriend(other, first, "request", 6)).changes, 0);
  assert.equal(await createStudyGroup(first, "orphan", "Test", 7), false);
  assert.equal(
    (
      await mutateGroup(
        other,
        { id: "race-group", host: other.handle },
        "invite",
        8,
        first,
      )
    ).changes,
    0,
  );
  assert.equal(
    await query(
      "SELECT 1 FROM edges WHERE a=? OR b=?",
      first.handle,
      first.handle,
    ).first(),
    null,
  );
  assert.equal(
    await query(
      "SELECT 1 FROM group_seats WHERE handle=?",
      first.handle,
    ).first(),
    null,
  );
  await query(
    "INSERT INTO members(id,handle,joined) VALUES(?,?,?)",
    "replacement",
    first.handle,
    9,
  ).run();
  assert.equal((await mutateFriend(first, other, "request", 10)).changes, 0);
  assert.equal((await mutateFriend(other, first, "request", 10)).changes, 0);
  assert.equal(
    await createStudyGroup(first, "orphan-reused", "Test", 11),
    false,
  );
  assert.equal(
    (
      await mutateFriend(
        other,
        { id: "replacement", handle: first.handle },
        "request",
        12,
      )
    ).changes,
    1,
  );
});

test("16 cleanup capability survives sign-out but never revokes a newer registration", async () => {
  const { registerPush, registrationStatus, revokePushToken, pushRegistered } =
    await import("@/app/server/push");
  await account("cleanup-a");
  await account("cleanup-b");
  const sub = {
    endpoint: "https://fcm.googleapis.com/fcm/send/cleanup",
    expirationTime: null,
    keys: { p256dh: "test", auth: "test" },
  };
  const old = await registerPush("cleanup-a", sub);
  assert.ok(old);
  const hash = Buffer.from(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(sub.endpoint),
    ),
  ).toString("hex");
  assert.equal((await registrationStatus("cleanup-a", hash)).cleanupToken, old);
  const fresh = await registerPush("cleanup-b", sub);
  assert.ok(fresh);
  assert.notEqual(old, fresh);
  await revokePushToken(old!);
  assert.equal(await pushRegistered("cleanup-b", sub.endpoint), true);
  await revokePushToken(fresh!);
  await revokePushToken(fresh!);
  assert.equal(await pushRegistered("cleanup-b", sub.endpoint), false);
});

test("16 parallel deletion and relationship/group creation leave no orphaned state", async () => {
  const { mutateFriend, createStudyGroup, mutateGroup } = await import(
    "@/app/server/social-mutations"
  );
  const { deleteAccount } = await import("@/app/server/account-deletion");
  for (const reverse of [false, true]) {
    const id = "parallel-delete-" + Number(reverse),
      peer = "parallel-peer-" + Number(reverse);
    const me = { id, handle: id },
      other = { id: peer, handle: peer };
    await account(id);
    await account(peer);
    assert.equal((await mutateFriend(me, other, "request", 1)).changes, 1);
    assert.equal((await mutateFriend(other, me, "accept", 2)).changes, 1);
    const group = "parallel-group-" + Number(reverse);
    await createStudyGroup(other, group, "Race", 3);
    const deletion = () => deleteAccount(id, id, null);
    const writes = () =>
      Promise.all([
        createStudyGroup(me, "owned-" + id, "Race", 4),
        mutateGroup(other, { id: group, host: peer }, "invite", 4, me),
        mutateFriend(me, other, "block", 4),
      ]);
    await Promise.all(
      reverse ? [deletion(), writes()] : [writes(), deletion()],
    );
    assert.equal(
      await query("SELECT 1 FROM edges WHERE a=? OR b=?", id, id).first(),
      null,
    );
    assert.equal(
      await query("SELECT 1 FROM group_seats WHERE handle=?", id).first(),
      null,
    );
    assert.equal(
      await query("SELECT 1 FROM study_groups WHERE host=?", id).first(),
      null,
    );
  }
});

test("11 canonical duplicate courses are invalid and legacy seats cannot credit an ambiguous course", async () => {
  const { valid } = await import("@/app/planner/validation");
  const { startRoomSeat, finishRoomSeat } = await import(
    "@/app/server/room-lifecycle"
  );
  const snap = await account("ambiguous-course");
  const d = {
    ...snap.data,
    courses: ["MATH 1ZB3", "MATH1ZB3"],
    courseIds: ["same", "same"],
    logs: {
      "2027-01-04-1": {
        mins: 45,
        reviewed: true,
        notes: "preserve historical duplicate",
      },
    },
  };
  // Seed a pre-migration snapshot, bypassing modern validation.
  await query(
    "UPDATE semester SET payload=? WHERE owner=?",
    JSON.stringify(d),
    snap.owner,
  ).run();
  const before = { ...snap, data: d };
  const now = Date.now();
  assert.equal(valid(d), false);
  assert.equal(
    await startRoomSeat(before, snap.owner, "f:" + snap.owner, 1, now - 120000),
    false,
  );
  await query(
    "INSERT INTO table_sessions(handle,session,room,course,day,started,elapsed,seen,semester_id,course_id) VALUES(?,?,?,?,?,?,?,?,?,?)",
    snap.owner,
    "legacy-ambiguous",
    "f:" + snap.owner,
    1,
    "2027-01-05",
    0,
    120000,
    now,
    d.semesterId!,
    "same",
  ).run();
  const seat = (await query(
    "SELECT * FROM table_sessions WHERE handle=?",
    snap.owner,
  ).first<Seat>())!;
  assert.equal(await finishRoomSeat(snap.owner, seat, now), undefined);
  const migrated = await load(snap.owner);
  assert.equal(
    new Set(
      migrated.data.courses.map((c) => c.toUpperCase().replace(/\s+/g, "")),
    ).size,
    2,
  );
  assert.deepEqual(migrated.data.logs, d.logs);
  assert.equal(
    (
      await query(
        "SELECT course_id FROM table_sessions WHERE handle=?",
        snap.owner,
      ).first<{ course_id: string | null }>()
    )?.course_id,
    null,
  );
  assert.ok(migrated.data.archivedCourses?.includes(1));
  assert.equal((await load(snap.owner)).revision, migrated.revision);
});

test("16 delayed legacy hash cleanup cannot remove a replacement token registration", async () => {
  const { registerPush, removePushHash, pushRegistered, removePush } =
    await import("@/app/server/push");
  const id = "legacy-hash";
  await account(id);
  const sub = {
    endpoint: "https://fcm.googleapis.com/fcm/send/legacy-hash",
    expirationTime: null,
    keys: { p256dh: "test", auth: "test" },
  };
  const hash = Buffer.from(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(sub.endpoint),
    ),
  ).toString("hex");
  await registerPush(id, sub);
  await query(
    "UPDATE push_registrations SET cleanup_token=NULL WHERE owner=?",
    id,
  ).run();
  await registerPush(id, sub);
  await removePushHash(id, hash);
  await removePush(id, sub.endpoint);
  assert.equal(await pushRegistered(id, sub.endpoint), true);
  await query(
    "UPDATE push_registrations SET cleanup_token=NULL WHERE owner=?",
    id,
  ).run();
  await removePushHash(id, hash);
  assert.equal(await pushRegistered(id, sub.endpoint), false);
});

test("05 source generations persist under concurrent reservation CAS and are independent per source", async () => {
  const { reserveScan, acceptBatch } = await import(
    "@/app/sync/companion-batches"
  );
  const { pairDevice, scanContext } = await import(
    "@/app/server/companion-devices"
  );
  const { makeBatches } = await import("../extension/batches.js");
  const owner = "generation-cas";
  const initial = await account(owner);
  const aDevice = crypto.randomUUID(),
    bDevice = crypto.randomUUID();
  await pairDevice(owner, aDevice);
  await pairDevice(owner, bDevice);
  const aToken = (await scanContext(owner, aDevice, initial.data.semesterId!))!
    .token;
  const bToken = (await scanContext(owner, bDevice, initial.data.semesterId!))!
    .token;
  const aId = crypto.randomUUID(),
    bId = crypto.randomUUID();
  const a = reserveScan(initial.data, aDevice, "Avenue", aId);
  const b = reserveScan(initial.data, bDevice, "Avenue", bId);
  assert.equal(a.scanGeneration, 1);
  assert.equal(b.scanGeneration, 1);
  assert.ok(
    await write(initial, a.data, undefined, {
      solo: undefined,
      device: { id: aDevice, token: aToken },
    }),
  );
  assert.equal(
    await write(initial, b.data, undefined, {
      solo: undefined,
      device: { id: bDevice, token: bToken },
    }),
    undefined,
  );
  const later = await load(owner);
  const rb = reserveScan(later.data, bDevice, "Avenue", bId);
  assert.equal(rb.scanGeneration, 2);
  assert.ok(
    await write(later, rb.data, undefined, {
      solo: undefined,
      device: { id: bDevice, token: bToken },
    }),
  );
  const current = await load(owner);
  assert.equal(
    reserveScan(current.data, aDevice, "Avenue", aId).scanGeneration,
    1,
  );
  assert.equal(
    reserveScan(current.data, aDevice, "Mosaic", crypto.randomUUID())
      .scanGeneration,
    1,
  );
  const report = {
    source: "Avenue",
    outcome: "partial",
    items: [],
    courses: [],
  };
  const coverage = { complete: true, reasons: [], rows: 0, courses: 0 };
  const batch = makeBatches(
    report,
    current.data,
    coverage,
    bId,
    rb.scanGeneration,
  )[0];
  const result = acceptBatch(current.data, bDevice, batch);
  assert.ok(
    await write(current, result.data, undefined, {
      solo: undefined,
      device: { id: bDevice, token: bToken },
    }),
  );
  const saved = await load(owner);
  assert.throws(
    () =>
      acceptBatch(
        saved.data,
        aDevice,
        makeBatches(report, initial.data, coverage, aId, a.scanGeneration)[0],
      ),
    /scan superseded/,
  );
  assert.equal(acceptBatch(saved.data, bDevice, batch).changed, false);
  assert.equal(saved.data.companionSources?.Avenue?.completedGeneration, 2);
});

test("11 legacy archived-first duplicate keeps the active course and historical indices", async () => {
  const { excludedCourse } = await import("@/app/sync/exclusions");
  const snap = await account("archived-first-duplicate");
  const d = {
    ...snap.data,
    courses: ["MATH 1ZB3", "MATH1ZB3"],
    courseIds: ["archived-id", "active-id"],
    archivedCourses: [0],
    excluded: [0],
    blockedCourses: ["MATH 1ZB3", "OTHER 100"],
    logs: {
      "2027-01-04-0": { mins: 45, reviewed: true, notes: "archived" },
      "2027-01-04-1": { mins: 60, reviewed: true, notes: "active" },
    },
  };
  await query(
    "UPDATE semester SET payload=? WHERE owner=?",
    JSON.stringify(d),
    snap.owner,
  ).run();
  await query(
    "INSERT INTO table_sessions(handle,session,room,course,day,started,elapsed,seen,semester_id,course_id) VALUES(?,?,?,?,?,?,?,?,?,?)",
    snap.owner,
    "ambiguous",
    "f:" + snap.owner,
    1,
    "2027-01-05",
    0,
    120000,
    Date.now(),
    d.semesterId!,
    "active-id",
  ).run();
  const migrated = await load(snap.owner);
  assert.deepEqual(migrated.data.archivedCourses, [0]);
  assert.deepEqual(migrated.data.excluded, [0]);
  assert.match(migrated.data.courses[0], /\[legacy 2\]$/);
  assert.equal(migrated.data.courses[1], "MATH1ZB3");
  assert.equal(migrated.data.courseIds?.[1], "active-id");
  assert.equal(excludedCourse(migrated.data, "MATH1ZB3"), false);
  assert.equal(excludedCourse(migrated.data, "OTHER 100"), true);
  assert.deepEqual(migrated.data.logs, d.logs);
  assert.equal(
    (
      await query(
        "SELECT course_id FROM table_sessions WHERE handle=?",
        snap.owner,
      ).first<{ course_id: string | null }>()
    )?.course_id,
    null,
  );
  assert.equal((await load(snap.owner)).revision, migrated.revision);
});
