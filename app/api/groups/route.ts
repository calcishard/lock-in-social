import { boundedJson } from "@/app/server/request-json";
import { add, todayISO, weekStart } from "@/app/dates";
import {
  creditedMinutes,
  ensureInvitation,
  query,
  relation,
  seat,
} from "@/app/server/group-store";
import { identity, json } from "@/app/server/store";
import { batch } from "@/db/sql";

export const dynamic = "force-dynamic";
type Group = { id: string; title: string; host: string; status: string };
const denied = () =>
  json({ message: "That group or invitation is no longer available." }, 404);
const fail = (message: string) => json({ message }, 400);
const getGroup = (name: string, id: string) =>
  query(
    "SELECT g.id,g.title,g.host,s.status FROM study_groups g JOIN group_seats s ON g.id=s.team WHERE s.handle=? AND g.id=?",
    name,
    id,
  ).first<Group>();
const missing = "Choose a friend who isn't already in this group.";
export async function GET(req: Request) {
  const me = await identity(req);
  if (!me) return json(null, 401);
  const self = me.handle;
  const url = new URL(req.url),
    id = url.searchParams.get("id");
  if (!id) {
    await ensureInvitation(self);
    const rows = await query(
      `SELECT g.id,g.title,g.host,s.status,(SELECT COUNT(*) FROM group_seats b WHERE b.team=g.id AND b.status='joined') AS size
 FROM study_groups g JOIN group_seats s ON g.id=s.team
 WHERE s.handle=? AND (s.status='joined' OR (s.status='invited' AND EXISTS(SELECT 1 FROM edges e WHERE e.a=min(g.host,s.handle) AND e.b=max(g.host,s.handle) AND e.state='accepted'))) ORDER BY g.created DESC`,
      self,
    ).all();
    return json({ groups: rows.results });
  }
  const group = await getGroup(self, id);
  if (group?.status !== "joined") return denied();
  const now = Date.now();
  // Fictional classmates reply after a short delay so a pending invite can be cancelled.
  await query(
    `UPDATE group_seats SET status='joined',changed=? WHERE team=? AND status='invited' AND changed<=?
 AND EXISTS(SELECT 1 FROM members m WHERE m.handle=group_seats.handle AND m.id='peer:'||m.handle)
 AND EXISTS(SELECT 1 FROM edges e WHERE e.a=min(?,group_seats.handle) AND e.b=max(?,group_seats.handle) AND e.state='accepted')`,
    now,
    id,
    now - 12000,
    group.host,
    group.host,
  ).run();
  const zone = await query(
    "SELECT json_extract(payload,'$.zone') AS zone FROM semester WHERE owner=?",
    me.id,
  ).first<string>("zone");
  const today = todayISO(zone ?? "UTC");
  const start = add(
    weekStart(today),
    url.searchParams.get("week") === "previous" ? -7 : 0,
  );
  const rows = await query(
    `SELECT s.handle, s.status, m.id, coalesce(json_extract(v.value,'$.group'),0) AS visible,
 json_extract(p.payload,'$.zone') AS zone,
 (SELECT json_group_object(l.key,json_object('mins',json_extract(l.value,'$.mins')))
 FROM json_each(p.payload,'$.logs') l WHERE substr(l.key,1,10) BETWEEN ? AND ?) AS entries
 FROM group_seats s
 JOIN members m ON s.handle=m.handle
 LEFT JOIN private_state v ON v.id='privacy:'||m.id
 LEFT JOIN semester p ON p.owner=m.id AND s.status='joined' AND json_extract(v.value,'$.group')=1
 WHERE s.team=? AND (s.status='joined' OR ?=1)
 AND NOT EXISTS(SELECT 1 FROM edges e WHERE e.a=min(?,s.handle) AND e.b=max(?,s.handle) AND e.state='blocked')`,
    start,
    add(start, 6),
    id,
    Number(group.host === self),
    self,
    self,
  ).all<{
    handle: string;
    id: string;
    status: string;
    visible: number;
    zone: string | null;
    entries: string;
  }>();
  const people = [],
    pending = [];
  for (const row of rows.results) {
    if (row.status === "invited") {
      pending.push(row.handle);
      continue;
    }
    if (!row.visible && !row.id.startsWith("peer:")) {
      people.push({
        handle: row.handle,
        hidden: true,
        total: 0,
        minutes: Array(7).fill(0),
      });
      continue;
    }
    const plan = row.zone
      ? { zone: row.zone, logs: JSON.parse(row.entries) }
      : null;
    const minutes = creditedMinutes(row.handle, plan, start, today);
    people.push({
      handle: row.handle,
      minutes,
      total: minutes.reduce((x, y) => x + y, 0),
    });
  }
  people.sort((a, b) => b.total - a.total || a.handle.localeCompare(b.handle));
  return json({ ...group, start, people, pending });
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
  const body = parsed.value as Record<string, unknown>;
  const { action, id } = body,
    self = me.handle,
    now = Date.now();
  if (action === "create") {
    const title =
      typeof body.title === "string"
        ? body.title.trim().replace(/\s+/g, " ")
        : "";
    if (!title || title.length > 48)
      return fail("Choose a name up to 48 characters.");
    const key = crypto.randomUUID();
    await batch([
      query(
        "INSERT INTO study_groups(id,title,host,created) VALUES(?,?,?,?)",
        key,
        title,
        self,
        now,
      ),
      seat(key, self, "joined", now),
    ]);
    return json({ id: key });
  }
  if (typeof id !== "string") return denied();
  const group = await getGroup(self, id);
  if (!group) return denied();
  const host = group.host === self;
  let result;
  if (group.status === "invited") {
    if (
      action === "join" &&
      (await relation(self, group.host)) === "accepted"
    ) {
      result = await query(
        "UPDATE group_seats SET status='joined',changed=? WHERE team=? AND handle=? AND status='invited'",
        now,
        id,
        self,
      ).run();
    } else if (action === "decline")
      result = await query(
        "DELETE FROM group_seats WHERE team=? AND handle=? AND status='invited'",
        id,
        self,
      ).run();
    else return denied();
  } else if (group.status !== "joined") return denied();
  else if (!host && action === "leave") {
    result = await query(
      "DELETE FROM group_seats WHERE team=? AND handle=? AND status='joined'",
      id,
      self,
    ).run();
  } else if (!host) return denied();
  else if (action === "delete") {
    result = await query(
      "DELETE FROM study_groups WHERE id=? AND host=?",
      id,
      self,
    ).run();
  } else {
    const handle = body.handle;
    if (typeof handle !== "string" || handle === self) return fail(missing);
    if (action === "invite") {
      if ((await relation(self, handle)) !== "accepted") return fail(missing);
      result = await query(
        `INSERT OR IGNORE INTO group_seats(team,handle,status,changed) SELECT ?,?,'invited',? WHERE NOT EXISTS(
 SELECT 1 FROM group_seats s JOIN edges e ON e.a=min(s.handle,?) AND e.b=max(s.handle,?) WHERE s.team=? AND e.state='blocked' AND s.status='joined')`,
        id,
        handle,
        now,
        handle,
        handle,
        id,
      ).run();
      if (!result.changes) return fail(missing);
    } else if (action === "cancel" || action === "remove") {
      result = await query(
        "DELETE FROM group_seats WHERE team=? AND handle=? AND status=?",
        id,
        handle,
        action === "cancel" ? "invited" : "joined",
      ).run();
    } else return denied();
  }
  return result.changes ? json({ ok: true }) : denied();
}
