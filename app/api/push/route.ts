import { boundedJson } from "@/app/server/request-json";
import {
  allowedEndpoint,
  keys,
  type Subscription,
  registeredHash,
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
      registered: await registeredHash(id, hash),
    });
  return json({
    key: (await keys(id)).publicKey,
    namespace: accountNamespace(id),
  });
}

export async function POST(req: Request) {
  const id = await owner(req);
  if (!id || !req.headers.get("content-type")?.startsWith("application/json"))
    return json(null, 403);
  const parsed = await boundedJson(req, 16384);
  if (!parsed.ok) return json(null, parsed.status);
  if (
    !parsed.value ||
    typeof parsed.value !== "object" ||
    Array.isArray(parsed.value)
  )
    return json(null, 400);
  const { sub, remove } = parsed.value as {
    sub: Subscription;
    remove?: boolean;
  };
  if (
    typeof sub?.endpoint !== "string" ||
    !allowedEndpoint(sub.endpoint) ||
    !sub.keys ||
    JSON.stringify(sub).length > 5000
  )
    return json(null, 400);
  if (remove) await removePush(id, sub.endpoint);
  else await registerPush(id, sub);
  return json({ ok: true });
}
