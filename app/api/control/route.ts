import { deleteAccount, deletionState } from "@/app/server/account-deletion";
import { getAuthUser } from "@/app/server/auth";
import { pushCount, removeAllPush } from "@/app/server/push";
import { photoStorage } from "@/app/server/photo-storage";
import { boundedJson } from "@/app/server/request-json";
import { active, describe } from "@/app/server/feeds";
import { query } from "@/app/server/group-store";
import {
  identity,
  json,
  keep,
  loadPlanner,
  member,
  secret,
  type Member,
} from "@/app/server/store";
import { batch } from "@/db/sql";

export const dynamic = "force-dynamic";
const bad = (message = "Please check your selection.") =>
  json({ message }, 400);
async function status(me: Member) {
  const id = me.id;
  const [saved, reports, devices, links, health] = await Promise.all([
    secret("privacy:" + id),
    secret("feedback:" + id),
    pushCount(id),
    active(id),
    secret("health:" + id),
  ]);
  return {
    share: !!me.share,
    ranked: !!me.ranked,
    group: !!saved?.group,
    requests: saved?.requests !== false,
    devices,
    links: describe(links),
    health: health ?? {},
    reports: reports ?? [],
  };
}

export async function GET(req: Request) {
  const me = await identity(req);
  if (!me) return json(null, 401);
  const id = me.id;
  const info = await status(me);
  if (!new URL(req.url).searchParams.has("export")) return json(info);
  const { handle: h, bio, joined } = me;
  const friends = await query(
    "SELECT CASE WHEN a=? THEN b ELSE a END AS handle,state,sender,changed FROM edges WHERE (a=? OR b=?) AND (state!='blocked' OR sender=?)",
    h,
    h,
    h,
    h,
  ).all();
  const groups = await query(
    "SELECT g.title,g.host,s.status,s.changed FROM group_seats s JOIN study_groups g ON g.id=s.team WHERE s.handle=?",
    h,
  ).all();
  const seat = await query(
    "SELECT course,day,started,elapsed,seen,shared FROM table_sessions WHERE handle=?",
    h,
  ).first();
  const profile = await secret("appearance:" + id),
    images: Record<string, string> = {};
  for (const k of ["avatar", "banner"])
    if (profile?.[k]) {
      const file = await photoStorage()?.get(
        "profile/" + encodeURIComponent(id) + "/" + profile[k],
      );
      if (file)
        images[k] =
          "data:image/jpeg;base64," +
          Buffer.from(await file.arrayBuffer()).toString("base64");
    }
  return json({
    exported: new Date().toISOString(),
    handle: h,
    bio,
    joined,
    profile,
    images,
    preferences: info,
    planner: (await loadPlanner(id)).data,
    previousSemester: await secret("semester-backup:" + id),
    legacyPins: await secret("rooms:" + id),
    friends: friends.results,
    groups: groups.results,
    activeSeat: seat || null,
  });
}

export async function POST(req: Request) {
  const auth = await getAuthUser();
  if (!auth?.userId) return json(null, 401);
  const id = auth.userId;
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return bad();
  const parsed = await boundedJson(req, 16384);
  if (!parsed.ok) return json(null, parsed.status);
  if (
    !parsed.value ||
    typeof parsed.value !== "object" ||
    Array.isArray(parsed.value)
  )
    return json(null, 400);
  const body = parsed.value as Record<string, unknown> | null;
  if (!body) return bad();
  const pending = await deletionState(id);
  if (pending) {
    if (body.action !== "resumeDeletion")
      return json({ message: "Account deletion pending." }, 403);
    const result = await deleteAccount(id, pending.handle);
    return json({
      deleted: result.phase === "complete",
      pending: result.phase !== "complete",
    });
  }
  const me = await identity(req);
  if (!me || me.id !== id) return json(null, 401);
  const h = me.handle;
  switch (body.action) {
    case "privacy": {
      const { share, ranked, group, requests } = body;
      if (
        typeof share !== "boolean" ||
        typeof ranked !== "boolean" ||
        typeof group !== "boolean" ||
        typeof requests !== "boolean"
      )
        return bad();
      await batch([
        query(
          "UPDATE members SET share=?,ranked=?,live=CASE WHEN ?=0 THEN 0 ELSE live END WHERE id=?",
          +share,
          +ranked,
          +share,
          id,
        ),
        query(
          "INSERT INTO private_state(id,value) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value",
          "privacy:" + id,
          JSON.stringify({ group, requests }),
        ),
      ]);
      break;
    }
    case "devices":
      await removeAllPush(id);
      break;
    case "feedback": {
      const items = (await secret("feedback:" + id)) || [];
      if (
        typeof body.category !== "string" ||
        !["Bug", "Suggestion", "Safety", "Accessibility"].includes(
          body.category,
        ) ||
        typeof body.detail !== "string" ||
        !body.detail.trim() ||
        body.detail.length > 1200
      )
        return bad();
      if (items.length >= 30)
        return bad("Download or clear old reports first.");
      await keep("feedback:" + id, [
        {
          id: crypto.randomUUID(),
          category: body.category,
          detail: body.detail.trim(),
          created: Date.now(),
        },
        ...items,
      ]);
      break;
    }
    case "clearFeedback":
      await keep("feedback:" + id, []);
      break;
    case "delete": {
      if (
        body.confirm !== "DELETE @" + h ||
        req.headers.get("x-lock-account") !== h
      )
        return bad("Enter the exact confirmation.");
      const result = await deleteAccount(id, h);
      return json({
        deleted: result.phase === "complete",
        pending: result.phase !== "complete",
      });
    }
    default:
      return bad();
  }
  const current = await member(id);
  return current ? json(await status(current)) : json(null, 401);
}
