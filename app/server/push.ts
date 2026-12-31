import { keep, secret } from "@/app/server/store";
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
    await keep(k, pair);
  }
  return pair;
}

export async function send(id: string, msg: string) {
  const subs: Subscription[] = (await secret("push:" + id)) || [];
  if (!subs.length) return 0;
  const pair = await keys(id);
  let sent = 0;
  for (const s of subs) {
    try {
      if (!allowedEndpoint(s.endpoint)) continue;
      const payload = await buildPushPayload(
        { data: msg, options: { ttl: 3600 } },
        s,
        pair,
      );
      const result = await fetch(s.endpoint, {
        ...payload,
        redirect: "error",
      } as RequestInit);
      if (result.ok) sent++;
    } catch {}
  }
  return sent;
}
