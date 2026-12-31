import { boundedJson } from "@/app/server/request-json";
import { todayISO } from "@/app/dates";
import { key, study } from "@/app/model";
import { peers } from "@/app/server/circle";
import { liveHosts, query, relation } from "@/app/server/group-store";
import { identity, json, load, write } from "@/app/server/store";
import { medals } from "@/app/social/achievements";
import {
  grace,
  type Chair,
  type MyChair,
  type RoomInfo,
} from "@/app/social/rooms/room-model";
import type { tableSessions } from "@/db/schema";

export const dynamic = "force-dynamic";
type Seat = typeof tableSessions.$inferSelect;
const getSeat = (handle: string) =>
  query("SELECT * FROM table_sessions WHERE handle=?", handle).first<Seat>();
const lost = () =>
  json({ message: "The room changed. Refresh your table." }, 409);
const unavailable = () =>
  json({ message: "You no longer have access to this table." }, 403);
const full = () =>
  json({ message: "All six seats are taken. Try another table." }, 409);
const running = (s: Seat, now: number) => s.started > 0 && now - s.seen < grace;
function elapsed(s: Seat, now: number) {
  return (
    s.elapsed +
    (s.started ? Math.max(0, Math.min(now, s.seen + grace) - s.started) : 0)
  );
}
function chair(s: Seat, now: number): Chair {
  return {
    handle: s.handle,
    ms: elapsed(s, now),
    running: running(s, now),
    cheer: s.cheer,
    expires: s.seen + grace,
  };
}
function mine(s: Seat | null, now: number): MyChair | null {
  return (
    s && {
      ...chair(s, now),
      course: s.course,
      day: s.day,
      session: s.session,
      room: s.room,
    }
  );
}
async function rooms(self: string, now: number, active: string | undefined) {
  const options: RoomInfo[] = [{ id: "f:" + self, title: "Friends’ table" }];
  const groups = await query(
    "SELECT 'g:'||g.id AS id,g.title FROM study_groups g JOIN group_seats s ON s.team=g.id WHERE s.handle=? AND s.status='joined' ORDER BY g.title",
    self,
  ).all<RoomInfo>();
  options.push(...groups.results);
  for (const handle of await liveHosts(self, now))
    options.push({ id: "f:" + handle, title: "@" + handle + "’s table" });
  if (
    active?.startsWith("f:") &&
    !options.some((x) => x.id === active) &&
    (await relation(self, active.slice(2))) === "accepted"
  )
    options.push({ id: active, title: "@" + active.slice(2) + "’s table" });
  return options;
}
// Real participants are read only after checking that the viewer belongs to this room.
// An inactive seat disappears even if the person closed their browser without leaving.
async function occupants(self: string, room: string, now: number) {
  const group = room.startsWith("g:"),
    host = room.slice(2);
  const rows = await query(
    `SELECT t.* FROM table_sessions t WHERE t.room=? AND t.seen>? AND t.handle<>?
 AND NOT EXISTS(SELECT 1 FROM edges e WHERE e.a=min(?,t.handle) AND e.b=max(?,t.handle) AND e.state='blocked')
 AND (${group ? "EXISTS(SELECT 1 FROM group_seats s WHERE s.team=? AND s.handle=t.handle AND s.status='joined')" : "t.handle=? OR EXISTS(SELECT 1 FROM edges e WHERE e.a=min(?,t.handle) AND e.b=max(?,t.handle) AND e.state='accepted')"}) ORDER BY t.handle LIMIT 6`,
    room,
    now - grace,
    self,
    self,
    self,
    ...(group ? [host] : [host, host, host]),
  ).all<Seat>();
  const seats = rows.results.map((s) => chair(s, now));
  // Retain the private site's fictional classmates, always yielding seats to people.
  if (seats.length >= 5) return seats;
  const eligible = await query(
    `SELECT m.handle FROM members m WHERE m.id='peer:'||m.handle AND
 ${group ? "EXISTS(SELECT 1 FROM group_seats s WHERE s.team=? AND s.handle=m.handle AND s.status='joined')" : "EXISTS(SELECT 1 FROM edges e WHERE e.a=min(?,m.handle) AND e.b=max(?,m.handle) AND e.state='accepted')"}
 AND NOT EXISTS(SELECT 1 FROM edges b WHERE b.a=min(?,m.handle) AND b.b=max(?,m.handle) AND b.state='blocked') ORDER BY m.joined,m.handle`,
    ...(group ? [host] : [host, host]),
    self,
    self,
  ).all<{ handle: string }>();
  for (const p of eligible.results) {
    if (seats.length >= 5) break;
    const n = peers.findIndex((f) => f.handle === p.handle);
    if (n < 0) continue;
    const cycle = 60_000 * (48 + n * 11);
    const ms = (now + (n + 1) * 936171) % cycle;
    seats.push({
      handle: p.handle,
      ms,
      running: true,
      cheer: 0,
      expires: now + grace,
    });
  }
  return seats;
}
async function snapshot(self: string, chosen: string) {
  const now = Date.now(),
    s = await getSeat(self);
  const choices = await rooms(self, now, s?.room);
  const selected =
    s?.room || (choices.some((o) => o.id === chosen) ? chosen : choices[0].id);
  const closed = !choices.some((o) => o.id === selected);
  const people = closed ? [] : await occupants(self, selected, now);
  return json({ choices, now, selected, closed, people, mine: mine(s, now) });
}

export async function GET(req: Request) {
  const me = await identity(req);
  if (!me) return json(null, 401);
  const params = new URL(req.url).searchParams;
  if (params.has("mine")) {
    const now = Date.now();
    return json({ mine: mine(await getSeat(me.handle), now), now });
  }
  return snapshot(me.handle, params.get("room") || "");
}
async function finish(id: string, s: Seat, now: number) {
  const ms = elapsed(s, now);
  for (let attempt = 0; attempt < 2; attempt++) {
    const snapshot = await load(id);
    const { data } = snapshot;
    if (data.tables?.last === s.session) break;
    if ((await getSeat(s.handle))?.session !== s.session) return lost();
    if (!data.courses[s.course])
      return json({ message: "That course is no longer in your plan." }, 409);
    const prior = study(data, s.day, s.course);
    const added = Math.min(1440 - prior.mins, Math.floor(ms / 60000));
    const total = prior.mins + added;
    const old = { ...data.earned };
    if (added) data.logs[key(s.day, s.course)] = { ...prior, mins: total };
    const tables = {
      last: s.session,
      best: Math.max(data.tables?.best || 0, Math.floor(s.shared / 60000)),
      visits: (data.tables?.visits || 0) + (ms >= 1500000 ? 1 : 0),
    };
    if (!(await write(snapshot, data, tables))) continue;
    await query(
      "DELETE FROM table_sessions WHERE handle=? AND session=?",
      s.handle,
      s.session,
    ).run();
    return json({
      ms,
      added,
      total,
      day: s.day,
      course: s.course,
      medals: medals
        .filter(([k]) => data.earned?.[k] && !old[k])
        .map((m) => m[1]),
    });
  }
  const current = await load(id);
  if (current.data.tables?.last === s.session)
    await query(
      "DELETE FROM table_sessions WHERE handle=? AND session=?",
      s.handle,
      s.session,
    ).run();
  return lost();
}

export async function POST(req: Request) {
  const me = await identity(req);
  if (!me) return json(null, 401);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return json(null, 415);
  const parsed = await boundedJson(req, 16384);
  if (!parsed.ok) return json(null, parsed.status);
  if (
    !parsed.value ||
    typeof parsed.value !== "object" ||
    Array.isArray(parsed.value)
  )
    return json(null, 400);
  const { action, room, course, session } = parsed.value as {
    action: string;
    room: string;
    course: number;
    session: string;
  };
  const self = me.handle,
    s = await getSeat(self),
    now = Date.now();
  if (action === "join") {
    if (s) return lost();
    if (!(await rooms(self, now, undefined)).some((o) => o.id === room))
      return unavailable();
    const { data } = await load(me.id);
    if (data.solo)
      return json({ message: "Finish your solo timer first." }, 409);
    if (!Number.isInteger(course) || !data.courses[course])
      return json({ message: "Choose a course first." }, 400);
    const inserted = await query(
      `INSERT OR IGNORE INTO table_sessions(handle,session,room,course,day,started,elapsed,seen)
 SELECT ?,?,?,?,?,?,0,? WHERE (SELECT COUNT(*) FROM table_sessions WHERE room=? AND seen>?)<6 AND NOT EXISTS (SELECT 1 FROM semester WHERE owner=? AND json_extract(payload, '$.solo') IS NOT NULL)`,
      self,
      crypto.randomUUID(),
      room,
      course,
      todayISO(data.zone),
      now,
      now,
      room,
      now - grace,
      me.id,
    ).run();
    return inserted.changes ? snapshot(self, room) : full();
  }
  if (!s || s.session !== session) return lost();
  if (!["finish", "pause", "resume", "beat", "cheer"].includes(action))
    return json(null, 400);
  const allowed = (await rooms(self, now, s.room)).some((o) => o.id === s.room);
  const others = allowed ? await occupants(self, s.room, now) : [];
  const stale = now - s.seen >= grace;
  const play =
    allowed && (action === "resume" || (action !== "pause" && running(s, now)));
  if (action === "resume" && !allowed) return unavailable();
  if (action === "resume" && stale && others.length >= 6) return full();
  const overlap = others.reduce(
    (longest, other) => (other.running ? Math.max(longest, other.ms) : longest),
    0,
  );
  const shared =
    s.shared +
    (s.started ? Math.min(grace, overlap, Math.max(0, now - s.seen)) : 0);
  if (action === "finish") return finish(me.id, { ...s, shared }, now);
  const updated = await query(
    `UPDATE table_sessions SET started=?,elapsed=?,seen=?,shared=?,cheer=? WHERE handle=? AND session=? AND seen=?
 AND (?=0 OR (SELECT COUNT(*) FROM table_sessions WHERE room=? AND seen>? AND handle<>?)<6)`,
    play ? now : 0,
    elapsed(s, now),
    stale && action !== "resume" ? s.seen : now,
    shared,
    action === "cheer" && now - s.cheer >= 6500 ? now : s.cheer,
    self,
    s.session,
    s.seen,
    +(stale && play),
    s.room,
    now - grace,
    self,
  ).run();
  if (!updated.changes && action !== "beat") return lost();
  return snapshot(self, s.room);
}
