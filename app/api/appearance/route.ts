import {
  isTheme,
  original,
  type Appearance,
  type Photo,
} from "@/app/profile/appearance";
import { visibleMember } from "@/app/server/circle";
import { identity, json, owner, secret } from "@/app/server/store";
import { query } from "@/db/sql";
import { getDb } from "@/db";
import { privateState } from "@/db/schema";
import { photoStorage } from "@/app/server/photo-storage";
import { and, eq } from "drizzle-orm";

export const maxDuration = 60;

const path = (user: string, uuid: string) =>
  "profile/" + encodeURIComponent(user) + "/" + uuid;
export async function GET(req: Request) {
  const me = await identity(req);
  if (!me) return json(null, 401);
  const viewer = me.id;
  const handle = new URL(req.url).searchParams.get("handle");
  const user = handle ? (await visibleMember(me, handle))?.id : viewer;
  if (!user) return json(null, 404);
  const profile: Appearance = (await secret("appearance:" + user)) ?? original;
  const query = new URL(req.url).searchParams;
  const photo = query.get("image");
  if (photo === null) return user === viewer ? json(profile) : json(null, 404);
  if (photo !== "avatar" && photo !== "banner") return json(null, 404);
  const uuid = profile[photo];
  if (!uuid || query.get("v") !== uuid) return json(null, 404);
  const file = await photoStorage()?.get(path(user, uuid));
  if (!file) return json(null, 404);
  return new Response(file.body, {
    headers: {
      "Content-Type": "image/jpeg",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

export async function POST(req: Request) {
  const user = await owner(req);
  if (!user) return json(null, 401);
  if (req.headers.get("x-lock-in") !== "profile") return json(null, 403);
  if (Number(req.headers.get("content-length")) > 4_000_000)
    return json(null, 413);
  const form = await req.formData().catch(() => null);
  if (!form) return json(null, 400);
  const theme = form.get("theme");
  const position = Number(form.get("position"));
  if (
    !isTheme(theme) ||
    !form.has("position") ||
    !Number.isInteger(position) ||
    position < 0 ||
    position > 100
  )
    return json(null, 400);
  const id = "appearance:" + user;
  const prev: Appearance = (await secret(id)) ?? original;
  if (form.get("revision") !== String(prev.revision)) return json(prev, 409);
  const next: Appearance = {
    ...prev,
    theme,
    position,
    revision: prev.revision + 1,
  };
  const uploads: { key: string; bytes: ArrayBuffer }[] = [];
  const replaced: string[] = [];
  const photos: Photo[] = ["banner", "avatar"];
  for (const photo of photos) {
    const value = form.get(photo);
    if (value === "keep") continue;
    const last = prev[photo];
    if (last) replaced.push(path(user, last));
    if (value === "default") {
      next[photo] = null;
      continue;
    }
    if (
      !value ||
      typeof value === "string" ||
      value.type !== "image/jpeg" ||
      value.size > (photo === "avatar" ? 600_000 : 2_200_000)
    )
      return json(null, 413);
    const bytes = await value.arrayBuffer();
    const buf = new Uint8Array(bytes);
    if (
      buf[0] !== 255 ||
      buf[1] !== 216 ||
      buf[2] !== 255 ||
      buf[buf.length - 2] !== 255 ||
      buf[buf.length - 1] !== 217
    )
      return json(null, 415);
    const uuid = crypto.randomUUID();
    next[photo] = uuid;
    uploads.push({ key: path(user, uuid), bytes });
  }
  const bucket = photoStorage();
  if ((uploads.length || replaced.length) && !bucket) return json(null, 503);
  const staged = uploads.map((u) => u.key);
  const operation = uploads.length ? crypto.randomUUID() : "";
  if (operation) {
    const lease = await query(
      "INSERT INTO photo_writes(owner,operation,expires) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM account_deletions WHERE owner=?)",
      user,
      operation,
      Date.now() + 120_000,
      user,
    ).run();
    if (!lease.changes)
      return json({ message: "Account deletion pending." }, 409);
  }
  try {
    for (const upload of uploads) await bucket!.put(upload.key, upload.bytes);
    // Switch both images together. A concurrent save must never delete the winning photos.
    const db = getDb(),
      value = JSON.stringify(next);
    const changed =
      prev.revision === 0
        ? await db
            .insert(privateState)
            .values({ id, value })
            .onConflictDoNothing()
            .returning()
        : await db
            .update(privateState)
            .set({ value })
            .where(
              and(
                eq(privateState.id, id),
                eq(privateState.value, JSON.stringify(prev)),
              ),
            )
            .returning();
    const discard = changed.length ? replaced : staged;
    if (discard.length) await bucket?.delete(discard).catch(() => {});
    return changed.length ? json(next) : json(await secret(id), 409);
  } catch {
    // If deletion froze the account after the upload began, never publish the staged file.
    await bucket?.delete(staged).catch(() => {});
    return json(null, 503);
  } finally {
    if (operation)
      await query(
        "DELETE FROM photo_writes WHERE owner=? AND operation=?",
        user,
        operation,
      ).run();
  }
}
