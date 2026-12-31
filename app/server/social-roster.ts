import { original, type Appearance } from "@/app/profile/appearance";
import { perUserProfile } from "@/app/server/circle";
import { inviteCount } from "@/app/server/group-store";
import { weeklyMinutes, type SocialSummary } from "@/app/server/social-summary";
import type { Member } from "@/app/server/store";
import { query } from "@/db/sql";

export const pageSize = 50;
type SummaryRow = Member & {
  summary: string | null;
  appearance: string | null;
  hosted: number;
};
type RosterRow = Omit<SummaryRow, "summary"> & {
  pair: string;
  state: string;
  sender: string;
};
const fields = "m.*,s.payload AS summary,p.value AS appearance";
const joins =
  "LEFT JOIN social_summary s ON s.owner=m.id LEFT JOIN private_state p ON p.id='appearance:'||m.id";

function compact(row: SummaryRow, me: Member, zone: string, now: number) {
  const peer = perUserProfile(row, zone, me.joined);
  if (peer)
    return {
      ...peer,
      live: !!row.share && peer.live,
      weekly: row.ranked ? peer.weekly : null,
    };
  const summary = row.summary
    ? (JSON.parse(row.summary) as SocialSummary)
    : null;
  return {
    handle: row.handle,
    bio: row.bio,
    appearance: row.appearance
      ? (JSON.parse(row.appearance) as Appearance)
      : original,
    level: summary?.level ?? 1,
    awards: summary?.awards ?? {},
    live: !!row.share && row.live > now,
    weekly:
      row.ranked && summary ? weeklyMinutes(summary, new Date(now)) : null,
  };
}

export async function readSocial(
  me: Member,
  cursor: string | null,
  summaryOnly = false,
  now = Date.now(),
) {
  const self = me.handle;
  // Demo auto-accept is one bounded statement, not a per-friend write.
  await query(
    "UPDATE edges SET state='accepted',changed=? WHERE state='pending' AND sender=? AND changed<=? AND (a=? OR b=?) AND EXISTS(SELECT 1 FROM members m WHERE m.handle=CASE WHEN edges.a=? THEN edges.b ELSE edges.a END AND m.id LIKE 'peer:%')",
    now,
    self,
    now - 12000,
    self,
    self,
    self,
  ).run();
  const [own, incomingCount, invites] = await Promise.all([
    query(
      `SELECT ${fields},0 AS hosted FROM members m ${joins} WHERE m.id=? AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.owner=m.id)`,
      me.id,
    ).first<SummaryRow>(),
    query(
      "SELECT COUNT(*) AS n FROM edges e JOIN members m ON m.handle=CASE WHEN e.a=? THEN e.b ELSE e.a END WHERE (e.a=? OR e.b=?) AND e.state='pending' AND e.sender<>? AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.owner=m.id)",
      self,
      self,
      self,
      self,
    ).first<number>("n"),
    inviteCount(self),
  ]);
  if (!own) return null;
  const zone = own.summary
    ? (JSON.parse(own.summary) as SocialSummary).zone
    : "UTC";
  const profile = {
    ...compact(own, me, zone, now),
    share: !!own.share,
    ranked: !!own.ranked,
  };
  const incoming: string[] = [],
    outgoing: string[] = [],
    blocked: string[] = [];
  const friends = [];
  let nextCursor: string | null = null;
  if (!summaryOnly) {
    const { results } = await query(
      `SELECT m.*,p.value AS appearance,e.pair,e.state,e.sender, EXISTS(SELECT 1 FROM table_sessions t WHERE t.handle=m.handle AND t.room='f:'||m.handle AND t.seen>?) AS hosted
       FROM edges e JOIN members m ON m.handle=CASE WHEN e.a=? THEN e.b ELSE e.a END LEFT JOIN private_state p ON p.id='appearance:'||m.id
       WHERE (e.a=? OR e.b=?) AND e.pair>? AND (e.state<>'blocked' OR e.sender=?) AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.owner=m.id)
       ORDER BY e.pair LIMIT ?`,
      now - 75000,
      self,
      self,
      self,
      cursor ?? "",
      self,
      pageSize + 1,
    ).all<RosterRow>();
    const page = results.slice(0, pageSize);
    if (results.length > pageSize) nextCursor = page[page.length - 1].pair;
    for (const row of page) {
      if (row.state === "blocked") {
        blocked.push(row.handle);
        continue;
      }
      if (row.state === "pending") {
        (row.sender === self ? outgoing : incoming).push(row.handle);
        continue;
      }
      if (row.state !== "accepted") continue;
      const peer = perUserProfile(row, zone, me.joined);
      const f = {
        handle: row.handle,
        appearance:
          peer?.appearance ??
          (row.appearance
            ? (JSON.parse(row.appearance) as Appearance)
            : original),
        live: !!row.share && (peer?.live ?? row.live > now),
      };
      friends.push({
        handle: f.handle,
        appearance: f.appearance,
        live: f.live,
        ranked: !!row.ranked,
        table:
          row.share && row.hosted
            ? "f:" + f.handle
            : f.live && row.id.startsWith("peer:")
              ? "f:" + self
              : undefined,
      });
    }
  }
  return {
    me: profile,
    incomingCount: incomingCount ?? 0,
    invites,
    friends,
    incoming,
    outgoing,
    blocked,
    nextCursor,
  };
}

// Read an individual profile only when requested; the relationship and
// visibility flags come from the same database snapshot as the summary.
export async function readSocialProfile(
  me: Member,
  handle: string,
  now = Date.now(),
) {
  const row = await query(
    `SELECT ${fields},EXISTS(SELECT 1 FROM table_sessions t WHERE t.handle=m.handle AND t.room='f:'||m.handle AND t.seen>?) AS hosted
     FROM members m ${joins} WHERE m.handle=? AND (m.id=? OR EXISTS(SELECT 1 FROM edges e WHERE e.pair=? AND e.state='accepted')) AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.owner=m.id)`,
    now - 75000,
    handle,
    me.id,
    [handle, me.handle].sort().join(":"),
  ).first<SummaryRow>();
  if (!row) return null;
  const f = compact(
    row,
    me,
    row.summary ? (JSON.parse(row.summary) as SocialSummary).zone : "UTC",
    now,
  );
  return {
    ...f,
    ranked: !!row.ranked,
    table:
      row.share && row.hosted
        ? "f:" + row.handle
        : f.live && row.id.startsWith("peer:")
          ? "f:" + me.handle
          : undefined,
  };
}
