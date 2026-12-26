import { db, owner, connected, json, secret } from "./store";
import { original } from "./appearance";
import { todayISO, weekStart, add } from "./model";
export const handlePattern = /^[a-z0-9_]{3,24}$/;
export function profile(me: string, handle: string) {
  if (!connected(me, handle)) return null;
  const row = db
    .prepare(
      "SELECT handle,bio,ranked,live,share,activity FROM users WHERE handle=?",
    )
    .get(handle);
  if (!row) return null;
  const a = JSON.parse(String(row.activity));
  const now = todayISO(a.zone);
  // Build an explicit projection. Never serialize a plan, identity row or raw settings.
  return {
    handle,
    bio: row.bio,
    appearance: secret("appearance:" + handle) ?? original,
    level: a.level || 1,
    awards: a.awards || {},
    live: !!row.share && Number(row.live) > Date.now(),
    weekly: row.ranked ? (a.week === weekStart(now) ? a.weekly : 0) : null,
    ...(me === handle ? { share: !!row.share, ranked: !!row.ranked } : {}),
  };
}
export function GET(req: Request) {
  const me = owner();
  const handle = new URL(req.url).searchParams.get("handle");
  if (handle !== null) {
    const value = profile(me, handle);
    return value ? json(value) : json(null, 404);
  }
  const friends = [],
    incoming: string[] = [],
    outgoing: string[] = [];
  for (const row of db
    .prepare("SELECT * FROM connections WHERE a=? OR b=?")
    .all(me, me)) {
    const other = String(row.a === me ? row.b : row.a);
    if (row.accepted) friends.push(profile(me, other));
    else (row.sender === me ? outgoing : incoming).push(other);
  }
  const blocked = db
    .prepare("SELECT blocked FROM blocks WHERE owner=? ORDER BY blocked")
    .all(me)
    .map((r) => String(r.blocked));
  return json({ me: profile(me, me), friends, incoming, outgoing, blocked });
}
export async function POST(req: Request) {
  const me = owner();
  const { action, handle: raw, bio, ranked, share, live } = await req.json();
  if (action === "settings") {
    if (
      typeof bio !== "string" ||
      bio.length > 160 ||
      typeof ranked !== "boolean" ||
      typeof share !== "boolean"
    )
      return json(null, 400);
    db.prepare(
      "UPDATE users SET bio=?, ranked=?,share=?,live=CASE WHEN ? THEN live ELSE 0 END WHERE handle=?",
    ).run(bio.trim(), +ranked, +share, +share, me);
    return json({ ok: true });
  }
  if (action === "presence") {
    db.prepare("UPDATE users SET live=? WHERE handle=? AND share=1").run(
      live === true ? Date.now() + 75000 : 0,
      me,
    );
    return json({ ok: true });
  }
  const other = String(raw || "")
    .trim()
    .replace(/^@/, "")
    .toLowerCase();
  if (!handlePattern.test(other) || other === me)
    return json({ message: "Enter another person's username." }, 400);
  const [a, b] = [me, other].sort();
  let changed = 0;
  if (action === "unblock") {
    changed = Number(
      db
        .prepare("DELETE FROM blocks WHERE owner=? AND blocked=?")
        .run(me, other).changes,
    );
  } else if (action === "block") {
    changed = Number(
      db
        .prepare(
          "INSERT OR IGNORE INTO blocks(owner,blocked) SELECT ?,? WHERE EXISTS(SELECT 1 FROM connections WHERE a=? AND b=?)",
        )
        .run(me, other, a, b).changes,
    );
  } else if (action === "request") {
    if (
      db
        .prepare(
          "SELECT 1 FROM blocks WHERE (owner=? AND blocked=?) OR (owner=? AND blocked=?)",
        )
        .get(me, other, other, me)
    )
      return json(
        { message: "This account isn't available for requests." },
        403,
      );
    if (!db.prepare("SELECT 1 FROM users WHERE handle=?").get(other))
      return json({ message: "Username not found. Check the spelling." }, 404);
    changed = Number(
      db
        .prepare("INSERT OR IGNORE INTO connections(a,b,sender) VALUES (?,?,?)")
        .run(a, b, me).changes,
    );
  } else if (action === "accept") {
    changed = Number(
      db
        .prepare(
          "UPDATE connections SET accepted=1 WHERE a=? AND b=? AND accepted=0 AND sender=?",
        )
        .run(a, b, other).changes,
    );
  } else if (action === "remove") {
    changed = Number(
      db
        .prepare("DELETE FROM connections WHERE a=? AND b=? AND accepted=1")
        .run(a, b).changes,
    );
  } else if (action === "decline" || action === "cancel") {
    changed = Number(
      db
        .prepare(
          "DELETE FROM connections WHERE a=? AND b=? AND accepted=0 AND sender=?",
        )
        .run(a, b, action === "decline" ? other : me).changes,
    );
  } else return json(null, 400);
  return changed
    ? json({ ok: true })
    : json(
        {
          message:
            "Already connected, pending or changed. Check the updated list.",
        },
        409,
      );
}
