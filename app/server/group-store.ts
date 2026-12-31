import { add, days, todayISO } from "@/app/dates";
import { pairKey, peerMinutes, peers } from "@/app/server/circle";
import { grace } from "@/app/social/rooms/room-model";
import { query, batch } from "@/db/sql";
import { activeMember, type MemberRef } from "@/app/server/social-mutations";
export { query } from "@/db/sql";

export const relation = (me: string, other: string) =>
  query(
    "SELECT state FROM edges WHERE pair=?",
    pairKey(me, other),
  ).first<string>("state");
export const seat = (id: string, handle: string, status: string, now: number) =>
  query(
    "INSERT INTO group_seats(team,handle,status,changed) VALUES(?,?,?,?)",
    id,
    handle,
    status,
    now,
  );

// One private invitation per account, including accounts from before groups existed.
// A declined invite or a departed member never gets automatically re-added.
export async function ensureInvitation(member: MemberRef) {
  const handle = member.handle;
  const id = "reading-" + handle;
  const result = await query(
    "SELECT 1 FROM study_groups WHERE id=?",
    id,
  ).first();
  if (result || (await relation(handle, "lumi_03")) !== "accepted") return;
  const now = Date.now();
  const list = ["lumi_03", "kai_png", "samthecat", handle];
  const statements = list.map((name) =>
    query(
      `INSERT OR IGNORE INTO group_seats(team,handle,status,changed) SELECT ?,?,?,? WHERE ${activeMember} AND EXISTS(SELECT 1 FROM study_groups WHERE id=? AND created=?)`,
      id,
      name,
      name === handle ? "invited" : "joined",
      now,
      member.id,
      handle,
      id,
      now,
    ),
  );
  await batch([
    query(
      `INSERT OR IGNORE INTO study_groups(id,title,host,created) SELECT ?,?,?,? WHERE ${activeMember} AND EXISTS(SELECT 1 FROM edges WHERE pair=? AND state='accepted') AND (SELECT count(*) FROM members m WHERE m.id IN ('peer:lumi_03','peer:kai_png','peer:samthecat') AND m.id='peer:'||m.handle AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.owner=m.id))=3`,
      id,
      "After Hours",
      "lumi_03",
      now,
      member.id,
      handle,
      pairKey(handle, "lumi_03"),
    ),
    ...statements,
  ]);
}

export async function inviteCount(member: MemberRef) {
  const handle = member.handle;
  await ensureInvitation(member);
  return (
    (await query(
      "SELECT COUNT(*) AS n FROM group_seats s JOIN study_groups g ON s.team=g.id JOIN edges e ON e.a=min(g.host,s.handle) AND e.b=max(g.host,s.handle) AND e.state='accepted' WHERE s.handle=? AND s.status='invited'",
      handle,
    ).first<number>("n")) || 0
  );
}

export function creditedMinutes(
  name: string,
  planner: { zone: string; logs: Record<string, { mins: number }> } | null,
  start: string,
  today: string,
) {
  const bins = Array<number>(7).fill(0);
  const index = peers.findIndex((f) => f.handle === name);
  if (index >= 0) {
    return bins.map((_, i) =>
      add(start, i) > today ? 0 : peerMinutes(index, i, start),
    );
  }
  if (!planner) return bins;
  const local = todayISO(planner.zone);
  for (const [key, log] of Object.entries(planner.logs)) {
    const d = key.slice(0, 10),
      i = days(start, d);
    if (d <= today && d <= local && i >= 0 && i < 7)
      bins[i] = Math.min(240, bins[i] + log.mins);
  }
  return bins;
}

export async function liveHosts(self: string, now: number) {
  const hosts = await query(
    `SELECT t.handle FROM table_sessions t JOIN edges e ON e.a=min(t.handle,?) AND e.b=max(t.handle,?) WHERE e.state='accepted' AND t.room='f:'||t.handle AND t.seen>?`,
    self,
    self,
    now - grace,
  ).all<{ handle: string }>();
  return hosts.results.map((row) => row.handle);
}
