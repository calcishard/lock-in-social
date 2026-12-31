import { batch, query } from "@/db/sql";

export type MemberRef = { id: string; handle: string };

// Verify both immutable identity and current handle in the write itself.
export const activeMember =
  "EXISTS(SELECT 1 FROM members m WHERE m.id=? AND m.handle=? AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.owner=m.id))";
const memberArgs = (m: MemberRef) => [m.id, m.handle];
export async function mutateFriend(
  me: MemberRef,
  target: MemberRef,
  action: string,
  changed: number,
) {
  const [a, b] = [me.handle, target.handle].sort();
  const pair = a + ":" + b,
    guard = activeMember + " AND " + activeMember;
  const args = [...memberArgs(me), ...memberArgs(target)];
  if (action === "request")
    return query(
      `INSERT INTO edges(pair,a,b,sender,state,changed) SELECT ?,?,?,?,'pending',? WHERE ${guard} AND coalesce((SELECT json_extract(value,'$.requests') FROM private_state WHERE id=?),1)<>0 ON CONFLICT DO NOTHING`,
      pair,
      a,
      b,
      me.handle,
      changed,
      ...args,
      "privacy:" + target.id,
    ).run();
  if (action === "accept")
    return query(
      `UPDATE edges SET state='accepted',changed=? WHERE pair=? AND state='pending' AND sender=? AND ${guard}`,
      changed,
      pair,
      target.handle,
      ...args,
    ).run();
  if (action === "block")
    return query(
      `UPDATE edges SET state='blocked',sender=?,changed=? WHERE pair=? AND state<>'blocked' AND ${guard}`,
      me.handle,
      changed,
      pair,
      ...args,
    ).run();
  if (!["unblock", "remove", "decline", "cancel"].includes(action))
    return { changes: 0 };
  const state =
    action === "unblock"
      ? "blocked"
      : action === "remove"
        ? "accepted"
        : "pending";
  return query(
    `DELETE FROM edges WHERE pair=? AND state=? AND (?='accepted' OR sender=?) AND ${guard}`,
    pair,
    state,
    state,
    action === "decline" ? target.handle : me.handle,
    ...args,
  ).run();
}

export async function createStudyGroup(
  me: MemberRef,
  id: string,
  title: string,
  now: number,
) {
  const rows = await batch([
    query(
      `INSERT INTO study_groups(id,title,host,created) SELECT ?,?,?,? WHERE ${activeMember}`,
      id,
      title,
      me.handle,
      now,
      ...memberArgs(me),
    ),
    query(
      `INSERT INTO group_seats(team,handle,status,changed) SELECT ?,?,'joined',? WHERE changes()=1 AND ${activeMember} AND EXISTS(SELECT 1 FROM study_groups WHERE id=? AND host=?)`,
      id,
      me.handle,
      now,
      ...memberArgs(me),
      id,
      me.handle,
    ),
  ]);
  return rows.every((r) => r.rowsAffected === 1);
}

export async function mutateGroup(
  me: MemberRef,
  group: { id: string; host: string },
  action: string,
  now: number,
  target?: MemberRef,
) {
  const { id, host } = group,
    self = me.handle;
  const hostGuard =
    "EXISTS(SELECT 1 FROM study_groups g JOIN group_seats s ON s.team=g.id WHERE g.id=? AND g.host=? AND s.handle=g.host AND s.status='joined')";
  const hostArgs = [id, self, ...memberArgs(me)];
  if (action === "join")
    return query(
      `UPDATE group_seats SET status='joined',changed=? WHERE team=? AND handle=? AND status='invited' AND ${activeMember} AND EXISTS(SELECT 1 FROM study_groups g JOIN members h ON h.handle=g.host JOIN edges e ON e.a=min(g.host,?) AND e.b=max(g.host,?) AND e.state='accepted' WHERE g.id=? AND g.host=? AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.owner=h.id))`,
      now,
      id,
      self,
      ...memberArgs(me),
      self,
      self,
      id,
      host,
    ).run();
  if (action === "decline" || action === "leave")
    return query(
      `DELETE FROM group_seats WHERE team=? AND handle=? AND status=? AND ${activeMember} AND EXISTS(SELECT 1 FROM study_groups g WHERE g.id=? AND g.host<>?)`,
      id,
      self,
      action === "decline" ? "invited" : "joined",
      ...memberArgs(me),
      id,
      self,
    ).run();
  if (action === "delete")
    return query(
      `DELETE FROM study_groups WHERE id=? AND ${hostGuard} AND ${activeMember}`,
      id,
      ...hostArgs,
    ).run();
  if (!target || target.handle === self) return { changes: 0 };
  if (action === "invite")
    return query(
      `INSERT OR IGNORE INTO group_seats(team,handle,status,changed) SELECT ?,?,'invited',? WHERE ${hostGuard} AND ${activeMember} AND ${activeMember}
    AND EXISTS(SELECT 1 FROM edges WHERE a=min(?,?) AND b=max(?,?) AND state='accepted')
    AND NOT EXISTS(SELECT 1 FROM group_seats s JOIN edges e ON e.a=min(s.handle,?) AND e.b=max(s.handle,?) WHERE s.team=? AND e.state='blocked' AND s.status='joined')`,
      id,
      target.handle,
      now,
      ...hostArgs,
      ...memberArgs(target),
      self,
      target.handle,
      self,
      target.handle,
      target.handle,
      target.handle,
      id,
    ).run();
  if (action === "cancel" || action === "remove")
    return query(
      `DELETE FROM group_seats WHERE team=? AND handle=? AND status=? AND ${hostGuard} AND ${activeMember} AND ${activeMember}`,
      id,
      target.handle,
      action === "cancel" ? "invited" : "joined",
      ...hostArgs,
      ...memberArgs(target),
    ).run();
  return { changes: 0 };
}
