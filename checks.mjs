import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { build } from "esbuild";
process.env.NODE_ENV = "test";
process.env.LOCKIN_DB = ":memory:";
process.env.APP_ORIGIN = "https://example.test";
process.env.INVITE_CODE = "members";
const { route } = await import("./dist/server.mjs");
const origin = process.env.APP_ORIGIN;
async function request(
  cookie,
  path,
  body,
  method = body ? "POST" : "GET",
  extra = {},
) {
  const form = body instanceof FormData;
  return route(
    new Request(origin + path, {
      method,
      headers: {
        origin,
        cookie,
        ...(form ? {} : { "content-type": "application/json" }),
        ...extra,
      },
      body: form ? body : JSON.stringify(body),
    }),
  );
}
const sign = async (handle, password = randomUUID()) => {
  const r = await request("", "/api/login", {
    handle,
    password,
    action: "register",
    invite: "members",
  });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("set-cookie"), /HttpOnly.*SameSite=Lax.*Secure/);
  return r.headers.get("set-cookie").split(";")[0];
};
const friend = (who, action, handle, opts = {}) =>
  request(who, "/api/friends", { action, handle, ...opts });
const read = async (who) => (await request(who, "/api/semester")).json();
const day = (delta) =>
  new Date(Date.now() + delta * 86400000).toISOString().slice(0, 10);
const sample = {
  school: "Confidential School",
  term: "Term Z",
  zone: "UTC",
  start: day(-100),
  finish: day(120),
  goal: 30,
  courses: ["ART 400", "BIO 402"],
  names: ["Art", "Biology"],
  links: {},
  times: ["09:00", "13:00"],
  items: [],
  logs: {
    [day(0) + "-0"]: { mins: 360, notes: "personal note", reviewed: true },
  },
  earned: { cosmos: "fake" },
};
const save = (who, data, revision = 0) =>
  request(who, "/api/semester", { data, revision }, "PUT");
const password = randomUUID();
const a = await sign("river", password),
  b = await sign("piper"),
  c = await sign("clover");
test("auth, invite codes, cross-site writes and stale tabs", async () => {
  assert.equal((await request("", "/api/semester")).status, 401);
  assert.equal(
    (
      await request("", "/api/login", {
        action: "register",
        handle: "luna",
        password,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request("", "/api/login", {
        action: "login",
        handle: "river",
        password: randomUUID(),
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await request(
        a,
        "/api/friends",
        { action: "request", handle: "piper" },
        "POST",
        { origin: "https://invalid.test" },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await request(a, "/api/semester", undefined, "GET", {
        "x-lock-account": "piper",
      })
    ).status,
    401,
  );
});
test("empty plans, isolation, conflict detection and long-lived medals", async () => {
  assert.deepEqual((await read(a)).data.courses, []);
  assert.equal((await save(a, sample)).status, 200);
  assert.equal((await save(a, sample)).status, 409);
  assert.deepEqual((await read(b)).data.logs, {});
  const earned = (await read(a)).data.earned;
  assert.equal(earned.spark, day(0));
  assert.equal(earned.cosmos, undefined);
  assert.equal((await save(a, { ...sample, logs: {} }, 1)).status, 200);
  assert.deepEqual((await read(a)).data.earned, earned);
  assert.equal((await save(a, sample, 2)).status, 200);
  assert.equal((await save(b, { ...sample, zone: "bad zone" })).status, 400);
});
test("real profile and photo access changes on acceptance and removal", async () => {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    revision: 0,
    theme: "Mint",
    position: 40,
    banner: "default",
  }))
    f.append(k, String(v));
  f.append(
    "avatar",
    new Blob([new Uint8Array([255, 216, 255, 217])], { type: "image/jpeg" }),
    "test.jpg",
  );
  const r = await request(a, "/api/appearance", f, "POST", {
    "x-lock-in": "profile",
  });
  assert.equal(r.status, 200);
  const photo =
    "/api/appearance?handle=river&image=avatar&v=" + (await r.json()).avatar;
  const path = "/api/friends?handle=river";
  for (const who of [b, c])
    for (const p of [photo, path])
      assert.equal((await request(who, p)).status, 404);
  assert.equal((await friend(a, "request", "RIVER")).status, 400);
  assert.equal((await friend(a, "request", "@Piper")).status, 200);
  assert.equal((await friend(b, "request", "river")).status, 409);
  assert.equal((await friend(a, "accept", "piper")).status, 409);
  assert.equal((await friend(c, "accept", "river")).status, 409);
  assert.equal((await request(b, path)).status, 404);
  assert.equal((await request(b, photo)).status, 404);
  const pending = await (await request(b, "/api/friends")).json();
  assert.deepEqual(pending.incoming, ["river"]);
  assert.deepEqual(pending.friends, []);
  assert.equal((await friend(b, "accept", "river")).status, 200);
  const card = await (await request(b, path)).json();
  assert.equal(card.appearance.theme, "Mint");
  assert.equal(card.awards.spark, day(0));
  assert.equal(card.weekly, null);
  assert.equal(card.live, false);
  assert.doesNotMatch(
    JSON.stringify(card),
    /ART 400|Confidential|personal note|password|rooms|logs|zone|grade/,
  );
  assert.equal((await request(b, photo)).status, 200);
  assert.equal((await request(c, path)).status, 404);
  await friend(a, "settings", null, { bio: "hey", share: true, ranked: true });
  await friend(a, "presence", null, { live: true });
  const active = await (await request(b, path)).json();
  assert.equal(active.weekly, 240);
  assert.equal(active.live, true);
  await friend(a, "settings", null, {
    bio: "hey",
    share: false,
    ranked: false,
  });
  assert.equal((await (await request(b, path)).json()).live, false);
  assert.equal((await friend(b, "remove", "river")).status, 200);
  for (const p of [photo, path])
    assert.equal((await request(b, p)).status, 404);
  assert.equal((await request(a, "/api/friends?handle=piper")).status, 404);
});
test("cancel and decline have distinct permissions", async () => {
  for (const [action, actor, other] of [
    ["cancel", a, b],
    ["decline", b, a],
  ]) {
    await friend(a, "request", "piper");
    assert.equal(
      (await friend(other, action, other === a ? "piper" : "river")).status,
      409,
    );
    assert.equal(
      (await friend(actor, action, actor === a ? "piper" : "river")).status,
      200,
    );
    assert.equal((await friend(b, "accept", "river")).status, 409);
  }
});
test("scoped MCP imports update stable IDs without leaking data to another user", async () => {
  const key = (
    await (await request(a, "/api/token", { action: "create" })).json()
  ).key;
  const rpc = (name, args) =>
    request(
      "",
      "/mcp",
      {
        method: "tools/call",
        id: 1,
        jsonrpc: "2.0",
        params: { name, arguments: args },
      },
      "POST",
      { authorization: "Bearer " + key },
    );
  const sync = async (offset) => {
    const res = await rpc("sync_course", {
      course: "BIO 402",
      items: [
        {
          title: "Report",
          source: "Canvas",
          sourceId: "report",
          type: "Assignment",
          date: day(offset),
          time: "13:00",
        },
      ],
    });
    return JSON.parse((await res.json()).result.content[0].text);
  };
  assert.equal((await sync(3)).added, 1);
  assert.equal((await sync(4)).updated, 1);
  assert.equal((await sync(4)).added, 0);
  const records = (await read(a)).data.items;
  assert.equal(records.length, 1);
  assert.equal(records[0].c, 1);
  assert.equal(records[0].date, day(4));
  assert.equal((await read(b)).data.items.length, 0);
  await request(a, "/api/token", { action: "revoke" });
  assert.equal((await rpc("read_planner", {})).status, 401);
});
test("streak thresholds, achievements, future dates and new term imports", async () => {
  await build({
    entryPoints: ["achievements.ts", "imports.ts", "childsmath.ts"],
    bundle: true,
    format: "esm",
    platform: "node",
    packages: "external",
    outdir: "dist/test",
    outExtension: { ".js": ".mjs" },
  });
  const { milestones, medals } = await import("./dist/test/achievements.mjs");
  const { parseLines, parseCalendar } = await import("./dist/test/imports.mjs");
  const { parseImportantDates } = await import("./dist/test/childsmath.mjs");
  const data = {
    ...sample,
    earned: {},
    start: "2031-08-15",
    finish: "2032-01-15",
    logs: {},
  };
  assert.equal(medals.length, new Set(medals.map((m) => m[0])).size);
  for (let i = 0; i < 90; i++) data.logs[day(-i) + "-0"] = { mins: 60 };
  assert.ok(milestones(data, day(0)).awards.quarter);
  delete data.logs[day(-89) + "-0"];
  data.logs[day(1) + "-0"] = { mins: 800 };
  assert.equal(milestones(data, day(0)).awards.quarter, undefined);
  assert.equal(
    parseLines("BIO 402 Exam due October 23 9:00 AM", "Coursework", 0, data)[0]
      .date,
    "2031-10-23",
  );
  assert.equal(
    parseLines("Report due 2031-02-28", "Coursework", 0, data).length,
    0,
  );
  assert.equal(
    parseImportantDates(
      "Assignment\tRelease Date\tDue Date\nAssignment 3\tSep 5\tSep 14 11:00 PM",
      1,
      data,
    )[0]?.assigned,
    "2031-09-05",
  );
  const rows = await parseCalendar(
    "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:arts\r\nDTSTART:20310905T080000Z\r\nDTEND:20310905T090000Z\r\nSUMMARY:ART 400 Lecture\r\nEND:VEVENT\r\nEND:VCALENDAR",
    "Timetable",
    1,
    data,
  );
  assert.equal(rows[0].type, "Class");
  assert.equal(rows[0].c, 0);
});
test("logout invalidates the session", async () => {
  await request(c, "/api/logout", {});
  assert.equal((await request(c, "/api/friends")).status, 401);
});
test("blocking ends requests and profile access, unblocking never restores a friendship", async () => {
  const left = await sign("grey"),
    right = await sign("green");
  for (const accepted of [false, true]) {
    assert.equal((await friend(left, "request", "green")).status, 200);
    if (accepted)
      assert.equal((await friend(right, "accept", "grey")).status, 200);
    assert.equal((await friend(right, "block", "grey")).status, 200);
    assert.equal(
      (await request(left, "/api/friends?handle=green")).status,
      404,
    );
    assert.deepEqual(
      (await (await request(left, "/api/friends")).json()).blocked,
      [],
    );
    assert.deepEqual(
      (await (await request(right, "/api/friends")).json()).blocked,
      ["grey"],
    );
    assert.equal((await friend(left, "request", "green")).status, 403);
    assert.equal((await friend(left, "unblock", "green")).status, 409);
    assert.equal((await friend(right, "unblock", "grey")).status, 200);
    assert.equal((await friend(right, "accept", "grey")).status, 409);
    assert.equal(
      (await request(left, "/api/friends?handle=green")).status,
      404,
    );
  }
});
test("the HTTP server serves the interface and handles a real cookie session", async (t) => {
  const { server } = await import("./dist/server.mjs");
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port;
  for (const file of [
    "/",
    "/main.css",
    "/main.js",
    "/brand/Sakura/lock-in.svg",
    "/banner.svg",
  ]) {
    const r = await fetch(url + file);
    assert.equal(r.status, 200);
    await r.arrayBuffer();
  }
  const r = await fetch(url + "/api/login", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ action: "login", handle: "river", password }),
  });
  assert.equal(r.status, 200);
  const cookie = r.headers.get("set-cookie").split(";")[0];
  const user = await fetch(url + "/api/me", { headers: { cookie } });
  assert.equal((await user.json()).handle, "river");
  assert.equal((await fetch(url + "/schema.sql")).status, 401);
});
