import { allowAction } from "@/app/server/limits";
import { boundedJson } from "@/app/server/request-json";
import { find, peers, handlePattern } from "@/app/server/circle";
import { readSocial, readSocialProfile } from "@/app/server/social-roster";
import { identity, json, secret } from "@/app/server/store";
import { getDb } from "@/db";
import { edges, members } from "@/db/schema";
import { and, eq, or, inArray } from "drizzle-orm";

import { mutateFriend } from "@/app/server/social-mutations";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const me = await identity(req);
  if (!me) return json(null, 401);
  const params = new URL(req.url).searchParams;
  const target = params.get("handle");
  if (target !== null) {
    const other = await readSocialProfile(me, target);
    return other ? json(other) : json(null, 404);
  }
  const cursor = params.get("cursor");
  if (cursor && cursor.length > 100) return json(null, 400);
  const result = await readSocial(me, cursor, params.get("summary") === "1");
  return result ? json(result) : json(null, 401);
}

export async function POST(req: Request) {
  const me = await identity(req);
  if (!me) return json(null, 401);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return json(null, 415);
  const parsed = await boundedJson(req, 16384);
  if (!parsed.ok) return json(null, parsed.status);
  if (
    !parsed.value ||
    typeof parsed.value !== "object" ||
    Array.isArray(parsed.value)
  )
    return json(null, 400);
  const {
    action,
    handle: raw,
    bio,
    share,
    ranked,
    live,
  } = parsed.value as {
    action: string;
    handle?: unknown;
    bio?: unknown;
    share?: unknown;
    ranked?: unknown;
    live?: unknown;
  };
  const db = getDb(),
    self = me.handle;
  if (action === "settings") {
    if (
      typeof bio !== "string" ||
      bio.length > 160 ||
      typeof ranked !== "boolean" ||
      typeof share !== "boolean"
    )
      return json(null, 400);
    await db
      .update(members)
      .set({
        bio: bio.trim(),
        share: +share,
        ranked: +ranked,
        ...(!share ? { live: 0 } : {}),
      })
      .where(eq(members.id, me.id));
    return json({ ok: true });
  }
  if (action === "presence") {
    await db
      .update(members)
      .set({ live: live === true ? Date.now() + 75000 : 0 })
      .where(and(eq(members.id, me.id), eq(members.share, 1)));
    return json({ ok: true });
  }
  const other = String(raw || "")
    .trim()
    .replace(/^@/, "")
    .toLowerCase();
  if (!handlePattern.test(other) || other === self)
    return json({ message: "Enter a friend's username." }, 400);
  const target = await find(other);
  if (!target)
    return json({ message: "Username not found. Check the spelling." }, 404);
  if (action === "request") {
    if (!(await allowAction(me.id, "friends", 20)))
      return json(
        { message: "Too many friend requests. Try again in a minute." },
        429,
      );
    if (target?.id.startsWith("peer:")) {
      const demo = await secret("demo:" + me.id);
      const existing = await db
        .select({ pair: edges.pair })
        .from(edges)
        .where(
          and(
            or(eq(edges.a, self), eq(edges.b, self)),
            or(
              inArray(
                edges.a,
                peers.map((p) => p.handle),
              ),
              inArray(
                edges.b,
                peers.map((p) => p.handle),
              ),
            ),
          ),
        )
        .get();
      if (!demo && !existing)
        return json(
          { message: "Username not found. Check the spelling." },
          404,
        );
    }
    if (!target || (await secret("privacy:" + target.id))?.requests === false)
      return json({ message: "Username not found. Check the spelling." }, 404);
  } else if (
    !["accept", "block", "unblock", "remove", "decline", "cancel"].includes(
      action,
    )
  )
    return json(null, 400);
  const result = await mutateFriend(me, target, action, Date.now());
  return result.changes
    ? json({ ok: true })
    : json(
        { message: "That action isn't available. Check the updated list." },
        409,
      );
}
