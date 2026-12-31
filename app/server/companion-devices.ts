import { batch, query } from "@/db/sql";

export async function pairDevice(owner: string, device: string) {
  const result = await batch([
    query(
      "INSERT INTO companion_devices(owner,device,paired) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM account_deletions WHERE owner=?) ON CONFLICT(owner,device) DO UPDATE SET paired=excluded.paired,token=NULL,expires=NULL,semester_id=NULL",
      owner,
      device,
      Date.now(),
      owner,
    ),
    query(
      "DELETE FROM companion_devices WHERE owner=? AND device NOT IN (SELECT device FROM companion_devices WHERE owner=? ORDER BY paired DESC,device LIMIT 8)",
      owner,
      owner,
    ),
  ]);
  return !!result[0].rowsAffected;
}
export const revokeDevices = (owner: string) =>
  query("DELETE FROM companion_devices WHERE owner=?", owner).run();
export const disconnectDevice = (owner: string, device: string) =>
  query(
    "DELETE FROM companion_devices WHERE owner=? AND device=?",
    owner,
    device,
  ).run();
export async function deviceCount(owner: string) {
  return Number(
    await query(
      "SELECT count(*) AS count FROM companion_devices WHERE owner=?",
      owner,
    ).first("count"),
  );
}
export async function pairedDevice(owner: string, device: string) {
  return !!(await query(
    "SELECT device FROM companion_devices WHERE owner=? AND device=?",
    owner,
    device,
  ).first());
}
export async function scanContext(
  owner: string,
  device: string,
  semesterId: string,
) {
  const now = Date.now();
  return query(
    "UPDATE companion_devices SET token=CASE WHEN semester_id=? AND expires>? THEN token ELSE ? END,expires=?,semester_id=? WHERE owner=? AND device=? AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE owner=?) AND EXISTS(SELECT 1 FROM semester WHERE owner=? AND json_extract(payload,'$.semesterId')=?) RETURNING token,expires",
    semesterId,
    now,
    crypto.randomUUID(),
    now + 5 * 60_000,
    semesterId,
    owner,
    device,
    owner,
    owner,
    semesterId,
  ).first<{ token: string; expires: number }>();
}
export async function authorizedScan(
  owner: string,
  device: string,
  token: string,
  semesterId: string,
) {
  return !!(await query(
    "SELECT device FROM companion_devices WHERE owner=? AND device=? AND token=? AND semester_id=? AND expires>? AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE owner=?)",
    owner,
    device,
    token,
    semesterId,
    Date.now(),
    owner,
  ).first());
}
