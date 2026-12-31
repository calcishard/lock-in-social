import { boundedJson } from "@/app/server/request-json";
import { allowedEndpoint, keys, type Subscription } from "@/app/server/push";
import { json, keep, owner, secret } from "@/app/server/store";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const id = await owner(req);
  return id ? json({ key: (await keys(id)).publicKey }) : json(null, 403);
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
  const k = "push:" + id;
  const rest = ((await secret(k)) || []).filter(
    (s: Subscription) => s.endpoint !== sub.endpoint,
  );
  if (!remove) rest.push(sub);
  await keep(k, rest.slice(-10));
  return json({ ok: true });
}
