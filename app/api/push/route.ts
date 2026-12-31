import { boundedJson } from "@/app/server/request-json";
import {
  allowedEndpoint,
  keys,
  type Subscription,
  registrationStatus,
  revokePushToken,
  removePushHash,
  registerPush,
  removePush,
} from "@/app/server/push";
import { json, owner } from "@/app/server/store";

import { accountNamespace } from "@/app/server/account-namespace";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const id = await owner(req);
  if (!id) return json(null, 403);
  const hash = new URL(req.url).searchParams.get("endpointHash");
  if (hash !== null)
    return json({
      namespace: accountNamespace(id),
      ...(await registrationStatus(id, hash)),
    });
  return json({
    key: (await keys(id)).publicKey,
    namespace: accountNamespace(id),
  });
}

export async function POST(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return json(null, 403);
  const parsed = await boundedJson(req, 16384);
  if (!parsed.ok) return json(null, parsed.status);
  if (
    !parsed.value ||
    typeof parsed.value !== "object" ||
    Array.isArray(parsed.value)
  )
    return json(null, 400);
  const { sub, remove, cleanupToken, endpointHash } = parsed.value as {
    sub: Subscription;
    remove?: boolean;
    cleanupToken?: unknown;
    endpointHash?: unknown;
  };
  // An opaque capability authorizes deletion of one registration only.
  // It works after sign-out and returns no account/registration information.
  if (typeof cleanupToken === "string") {
    if (!/^[0-9a-f-]{36}$/i.test(cleanupToken)) return json(null, 400);
    try {
      await revokePushToken(cleanupToken);
      return json({ ok: true });
    } catch {
      return json(null, 503);
    }
  }
  const id = await owner(req);
  if (!id) return json(null, 403);
  if (
    remove &&
    typeof endpointHash === "string" &&
    /^[a-f0-9]{64}$/.test(endpointHash)
  ) {
    await removePushHash(id, endpointHash);
    return json({ ok: true });
  }
  if (
    typeof sub?.endpoint !== "string" ||
    !allowedEndpoint(sub.endpoint) ||
    !sub.keys ||
    JSON.stringify(sub).length > 5000
  )
    return json(null, 400);
  if (remove) {
    await removePush(id, sub.endpoint);
    return json({ ok: true });
  }
  const token = await registerPush(id, sub);
  return token ? json({ ok: true, cleanupToken: token }) : json(null, 409);
}
