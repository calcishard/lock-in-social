import { batch, query } from "@/db/sql";
import { photoStorage } from "@/app/server/photo-storage";

type Deletion = {
  owner: string;
  handle: string;
  phase: "database" | "photos" | "complete";
  photos: number;
  requested: number;
};
type PhotoBucket = Pick<
  NonNullable<ReturnType<typeof photoStorage>>,
  "list" | "delete"
>;
export const deletionState = (owner: string) =>
  query(
    "SELECT * FROM account_deletions WHERE owner=?",
    owner,
  ).first<Deletion>();

export async function deleteAccount(
  owner: string,
  handle: string,
  bucket: PhotoBucket | null = photoStorage(),
) {
  const existing = await deletionState(owner);
  if (existing?.phase === "complete") return existing;
  if (!existing || existing.phase === "database") {
    // The tombstone and database cleanup commit together. The phase guard
    // prevents a repeated request from touching a later owner of this handle.
    const guard =
      "EXISTS(SELECT 1 FROM account_deletions WHERE owner=? AND phase='database')";
    await batch([
      query(
        "INSERT INTO account_deletions(owner,handle,phase,photos,requested) SELECT ?,?,'database',CASE WHEN EXISTS(SELECT 1 FROM private_state WHERE id=? AND (json_extract(value,'$.avatar') IS NOT NULL OR json_extract(value,'$.banner') IS NOT NULL)) OR EXISTS(SELECT 1 FROM photo_writes WHERE owner=?) OR ?=1 THEN 1 ELSE 0 END,? ON CONFLICT(owner) DO NOTHING",
        owner,
        handle,
        "appearance:" + owner,
        owner,
        +!!bucket,
        Date.now(),
      ),
      query(
        `DELETE FROM table_sessions WHERE handle=? AND ${guard}`,
        handle,
        owner,
      ),
      query(
        `UPDATE table_sessions SET room='closed',elapsed=elapsed+CASE WHEN started>0 THEN max(0,min(?,seen+75000)-started) ELSE 0 END,started=0 WHERE room=? AND ${guard}`,
        Date.now(),
        "f:" + handle,
        owner,
      ),
      query(
        `DELETE FROM group_seats WHERE handle=? AND ${guard}`,
        handle,
        owner,
      ),
      query(
        `UPDATE study_groups SET host=(SELECT s.handle FROM group_seats s JOIN members m ON m.handle=s.handle WHERE s.team=study_groups.id AND status='joined' AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.owner=m.id) ORDER BY changed,s.handle LIMIT 1) WHERE host=? AND EXISTS(SELECT 1 FROM group_seats s JOIN members m ON m.handle=s.handle WHERE s.team=study_groups.id AND status='joined' AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.owner=m.id)) AND ${guard}`,
        handle,
        owner,
      ),
      query(
        `DELETE FROM study_groups WHERE host=? AND ${guard}`,
        handle,
        owner,
      ),
      query(
        `DELETE FROM edges WHERE (a=? OR b=?) AND ${guard}`,
        handle,
        handle,
        owner,
      ),
      query("DELETE FROM companion_devices WHERE owner=?", owner),
      query("DELETE FROM push_registrations WHERE owner=?", owner),
      query("DELETE FROM social_summary WHERE owner=?", owner),
      query("DELETE FROM semester WHERE owner=?", owner),
      query(
        "DELETE FROM private_state WHERE substr(id,instr(id,':')+1)=?",
        owner,
      ),
      query("DELETE FROM members WHERE id=?", owner),
      query(
        "UPDATE account_deletions SET phase='photos' WHERE owner=? AND phase='database'",
        owner,
      ),
    ]);
  }
  const pending = (await deletionState(owner))!;
  if (pending.phase !== "photos") return pending;
  // Uploads are fenced before external I/O; wait for live writes to finish or
  // for their lease (longer than the route's hard execution limit) to expire.
  if (
    await query(
      "SELECT operation FROM photo_writes WHERE owner=? AND expires>?",
      owner,
      Date.now(),
    ).first()
  )
    return pending;
  if (pending.photos && !bucket) return pending;
  if (bucket) {
    try {
      const prefix = "profile/" + encodeURIComponent(owner) + "/";
      for (let page = 0; page < 20; page++) {
        const result = await bucket.list({ prefix, limit: 100 });
        const keys = result.objects.map((o) => o.key);
        if (keys.some((k) => !k.startsWith(prefix))) return pending;
        if (keys.length) await bucket.delete(keys);
        if (!result.truncated) break;
        if (page === 19 || !keys.length) return pending;
      }
    } catch {
      return pending;
    }
  }
  await batch([
    query("DELETE FROM photo_writes WHERE owner=?", owner),
    query(
      "UPDATE account_deletions SET phase='complete',handle='',photos=0 WHERE owner=? AND phase='photos'",
      owner,
    ),
  ]);
  return (await deletionState(owner))!;
}
