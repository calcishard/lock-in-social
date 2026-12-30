import {
  find,
  handlePattern,
  pairKey,
  profile,
  visibleMember,
} from "@/app/server/circle";
import { inviteCount, liveHosts } from "@/app/server/group-store";
import { identity, json, load, secret } from "@/app/server/store";
import { getDb } from "@/db";
import { edges, members } from "@/db/schema";
import { and, eq, ne, or, sql } from "drizzle-orm";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const me = await identity(req);
  if (!me) return json(null, 401);
  const { data } = await load(me.id);
  const { zone } = data;
  const target = new URL(req.url).searchParams.get("handle");
  if (target !== null) {
    const other = await visibleMember(me, target);
    return other ? json(await profile(other, me, zone, data)) : json(null, 404);
  }
  const db = getDb(),
    self = me.handle;
  const rows = await db
    .select({ edge: edges, other: members })
    .from(edges)
    .leftJoin(
      members,
      eq(
        members.handle,
        sql`case when ${edges.a}=${self} then ${edges.b} else ${edges.a} end`,
      ),
    )
    .where(or(eq(edges.a, self), eq(edges.b, self)));
  const incoming: string[] = [],
    outgoing: string[] = [],
    blocked: string[] = [],
    friends = [];
  for (const { edge: row, other } of rows) {
    const name = row.a === self ? row.b : row.a;
    if (row.state === "blocked") {
      if (row.sender === self) blocked.push(name);
      continue;
    }
    if (row.state === "pending" && row.sender !== self) {
      incoming.push(name);
      continue;
    }

    if (!other) continue;
    if (row.state === "pending") {
      if (!other.id.startsWith("peer:") || row.changed > Date.now() - 12000) {
        outgoing.push(name);
        continue;
      }
      const accepted = await db
        .update(edges)
        .set({ state: "accepted", changed: Date.now() })
        .where(
          and(
            eq(edges.pair, row.pair),
            eq(edges.state, "pending"),
            eq(edges.sender, self),
            eq(edges.changed, row.changed),
          ),
        )
        .returning();
      if (!accepted.length) continue;
    }
    friends.push(await profile(other, me, zone, data));
  }
  const [hosts, ownProfile, invites] = await Promise.all([
    liveHosts(self, Date.now()),
    profile(me, me, zone, data),
    inviteCount(self),
  ]);
  const hosted = new Set(hosts);
  return json({
    me: ownProfile,
    invites,
    friends: friends.map((f) => ({
      ...f,
      table: hosted.has(f.handle)
        ? "f:" + f.handle
        : f.live && f.appearance.avatar?.startsWith("art")
          ? "f:" + self
          : undefined,
    })),
    incoming,
    outgoing,
    blocked,
  });
}

export async function POST(req: Request) {
  const me = await identity(req);
  if (!me) return json(null, 401);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return json(null, 415);
  const {
    action,
    handle: raw,
    bio,
    share,
    ranked,
    live,
  } = (await req.json()) as {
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
  const [a, b] = [self, other].sort(),
    pair = pairKey(a, b),
    which = eq(edges.pair, pair),
    changed = Date.now();
  let result;
  if (action === "request") {
    const target = await find(other);
    if (!target || (await secret("privacy:" + target.id))?.requests === false)
      return json({ message: "Username not found. Check the spelling." }, 404);
    result = await db
      .insert(edges)
      .values({ pair, a, b, changed, state: "pending", sender: self })
      .onConflictDoNothing()
      .returning();
  } else if (action === "accept") {
    result = await db
      .update(edges)
      .set({ state: "accepted", changed })
      .where(and(which, eq(edges.state, "pending"), eq(edges.sender, other)))
      .returning();
  } else if (action === "block") {
    result = await db
      .update(edges)
      .set({ state: "blocked", sender: self, changed })
      .where(and(which, ne(edges.state, "blocked")))
      .returning();
  } else if (["unblock", "remove", "decline", "cancel"].includes(action)) {
    result = await db
      .delete(edges)
      .where(
        and(
          which,
          eq(
            edges.state,
            action === "unblock"
              ? "blocked"
              : action === "remove"
                ? "accepted"
                : "pending",
          ),
          action === "remove"
            ? undefined
            : eq(edges.sender, action === "decline" ? other : self),
        ),
      )
      .returning();
  } else return json(null, 400);
  return result.length
    ? json({ ok: true })
    : json(
        { message: "That action isn't available. Check the updated list." },
        409,
      );
}
