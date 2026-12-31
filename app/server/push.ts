import { query, batch } from "@/db/sql";
import { accountNamespace } from "@/app/server/account-namespace";
import { secret } from "@/app/server/store";
import { buildPushPayload } from "@block65/webcrypto-web-push";

export type Subscription = Parameters<typeof buildPushPayload>[1];
export function allowedEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint);
    return (
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^(?:fcm\.googleapis\.com|(?:[\w-]+\.)*push\.apple\.com|(?:[\w-]+\.)*push\.services\.mozilla\.com|(?:[\w-]+\.)*notify\.windows\.com)$/.test(
        url.hostname,
      )
    );
  } catch {
    return false;
  }
}

export async function keys(id: string) {
  const k = "key:" + id;
  let pair = await secret(k);
  if (!pair) {
    const p = (await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    const priv = await crypto.subtle.exportKey("jwk", p.privateKey);
    if (!process.env.LOCK_IN_ORIGIN)
      throw new Error("Set LOCK_IN_ORIGIN for push notifications.");
    pair = {
      publicKey: Buffer.from(
        await crypto.subtle.exportKey("raw", p.publicKey),
      ).toString("base64url"),
      privateKey: priv.d,
      subject: process.env.LOCK_IN_ORIGIN,
    };
    await query(
      "INSERT INTO private_state(id,value) SELECT ?,? WHERE EXISTS(SELECT 1 FROM members WHERE id=?) AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE owner=?) ON CONFLICT(id) DO NOTHING",
      k,
      JSON.stringify(pair),
      id,
      id,
    ).run();
    pair = await secret(k);
  }
  if (!pair) throw Error("Account unavailable.");
  return pair;
}

export async function registerPush(id: string, sub: Subscription) {
  if (!allowedEndpoint(sub.endpoint)) throw Error("Unsupported push endpoint.");
  const token = crypto.randomUUID();
  const result = await batch([
    query(
      "INSERT INTO push_registrations(endpoint,owner,subscription,cleanup_token) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM members WHERE id=?) AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE owner=?) ON CONFLICT(endpoint) DO UPDATE SET owner=excluded.owner,subscription=excluded.subscription,cleanup_token=excluded.cleanup_token",
      sub.endpoint,
      id,
      JSON.stringify(sub),
      token,
      id,
      id,
    ),
    query(
      "DELETE FROM push_registrations WHERE owner=? AND endpoint NOT IN (SELECT endpoint FROM push_registrations WHERE owner=? ORDER BY rowid DESC LIMIT 10)",
      id,
      id,
    ),
  ]);
  return result[0].rowsAffected ? token : null;
}
export async function pushRegistered(id: string, endpoint: string) {
  return !!(await query(
    "SELECT endpoint FROM push_registrations WHERE owner=? AND endpoint=?",
    id,
    endpoint,
  ).first());
}
export const removePush = (id: string, endpoint: string) =>
  query(
    "DELETE FROM push_registrations WHERE owner=? AND endpoint=? AND cleanup_token IS NULL",
    id,
    endpoint,
  ).run();
export const removeAllPush = (id: string) =>
  query("DELETE FROM push_registrations WHERE owner=?", id).run();
export async function pushCount(id: string) {
  return Number(
    await query(
      "SELECT count(*) AS n FROM push_registrations WHERE owner=?",
      id,
    ).first("n"),
  );
}
const endpointHash = async (endpoint: string) =>
  Buffer.from(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)),
  ).toString("hex");
export async function registrationStatus(id: string, hash: string) {
  const { results } = await query(
    "SELECT endpoint,cleanup_token FROM push_registrations WHERE owner=?",
    id,
  ).all<{ endpoint: string; cleanup_token: string | null }>();
  for (const row of results) {
    if ((await endpointHash(row.endpoint)) !== hash) continue;
    if (row.cleanup_token)
      return { registered: true, cleanupToken: row.cleanup_token };
    // Lazily give legacy registrations a revocation capability, scoped to
    // this exact registration. A later re-registration rotates the token.
    const { results: updated } = await query(
      "UPDATE push_registrations SET cleanup_token=coalesce(cleanup_token,?) WHERE owner=? AND endpoint=? AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE owner=?) RETURNING cleanup_token",
      crypto.randomUUID(),
      id,
      row.endpoint,
      id,
    ).all<{ cleanup_token: string }>();
    if (updated[0])
      return { registered: true, cleanupToken: updated[0].cleanup_token };
  }
  return { registered: false };
}
export async function registeredHash(id: string, hash: string) {
  return (await registrationStatus(id, hash)).registered;
}
export const revokePushToken = (token: string) =>
  query("DELETE FROM push_registrations WHERE cleanup_token=?", token).run();
export async function removePushHash(id: string, hash: string) {
  const { results } = await query(
    "SELECT endpoint FROM push_registrations WHERE owner=? AND cleanup_token IS NULL",
    id,
  ).all<{ endpoint: string }>();
  for (const row of results) {
    if ((await endpointHash(row.endpoint)) !== hash) continue;
    // A concurrent registration may rotate the token after the read.
    await query(
      "DELETE FROM push_registrations WHERE owner=? AND endpoint=? AND cleanup_token IS NULL",
      id,
      row.endpoint,
    ).run();
  }
}

export async function send(id: string, msg: string) {
  const { results } = await query(
    "SELECT subscription,cleanup_token FROM push_registrations WHERE owner=? LIMIT 10",
    id,
  ).all<{ subscription: string; cleanup_token: string | null }>();
  if (!results.length) return 0;
  const pair = await keys(id);
  const sent = await Promise.allSettled(
    results.map(async (row) => {
      const s: Subscription = JSON.parse(row.subscription);
      if (
        !allowedEndpoint(s.endpoint) ||
        !(await pushRegistered(id, s.endpoint))
      )
        return false;
      const payload = await buildPushPayload(
        {
          data: JSON.stringify({ namespace: accountNamespace(id), body: msg }),
          options: { ttl: 3600 },
        },
        s,
        pair,
      );
      const res = await fetch(s.endpoint, {
        ...payload,
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      } as RequestInit);
      if (res.status === 404 || res.status === 410)
        await query(
          "DELETE FROM push_registrations WHERE owner=? AND endpoint=? AND subscription=? AND coalesce(cleanup_token,'')=?",
          id,
          s.endpoint,
          row.subscription,
          row.cleanup_token || "",
        ).run();
      return res.ok;
    }),
  );
  return sent.filter((r) => r.status === "fulfilled" && r.value).length;
}

// Next's after() runs this only after the response. Scheduling and delivery
// are both best-effort; neither is allowed to change a successful save.
export function deferPush(
  id: string,
  message: string,
  schedule: (job: () => Promise<void>) => unknown,
) {
  try {
    schedule(async () => {
      try {
        await send(id, message);
      } catch {
        /* delivery is best effort */
      }
    });
  } catch {
    /* a missing request context cannot invalidate a committed write */
  }
}
