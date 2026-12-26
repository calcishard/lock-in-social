import { db, connected, keep } from "./store";
import { owner, json, secret } from "./store";
import { original, isTheme, type Appearance, type Photo } from "./appearance";

const path = (user: string, uuid: string) =>
  "profile/" + encodeURIComponent(user) + "/" + uuid;
export async function GET(req: Request) {
  const viewer = owner();
  const user = new URL(req.url).searchParams.get("handle") || viewer;
  if (!connected(viewer, user)) return json(null, 404);
  if (!user) return json(null, 401);
  const profile: Appearance = (await secret("appearance:" + user)) ?? original;
  const query = new URL(req.url).searchParams;
  const photo = query.get("image");
  if (photo === null) return viewer === user ? json(profile) : json(null, 404);
  if (photo !== "avatar" && photo !== "banner") return json(null, 404);
  const uuid = profile[photo];
  if (!uuid || query.get("v") !== uuid) return json(null, 404);
  const file = db
    .prepare("SELECT bytes FROM photos WHERE id=?")
    .get(path(user, uuid));
  if (!file) return json(null, 404);
  return new Response(new Uint8Array(file.bytes as Uint8Array), {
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
  const user = await owner();
  if (!user) return json(null, 401);
  if (req.headers.get("x-lock-in") !== "profile") return json(null, 403);
  if (Number(req.headers.get("content-length")) > 5_000_000)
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
      value.size > (photo === "avatar" ? 900_000 : 4_000_000)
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

  db.exec("BEGIN IMMEDIATE");
  try {
    const current = secret(id) ?? original;
    if (current.revision !== prev.revision) {
      db.exec("ROLLBACK");
      return json(current, 409);
    }
    for (const file of uploads)
      db.prepare("INSERT INTO photos VALUES(?,?)").run(
        file.key,
        new Uint8Array(file.bytes),
      );
    keep(id, next);
    for (const old of replaced)
      db.prepare("DELETE FROM photos WHERE id=?").run(old);
    db.exec("COMMIT");
    return json(next);
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
