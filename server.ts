import { createServer } from "node:http";
import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { db, json, auth } from "./store";
import * as semester from "./semester-api";
import * as appearance from "./appearance-api";
import * as friends from "./friends-api";
import * as location from "./location-api";
import * as feeds from "./feeds-api";
import * as childsmath from "./childsmath-api";
import * as push from "./push-api";
import * as mcp from "./mcp";
const port = Number(process.env.PORT || 3000);
const site = new URL(process.env.APP_ORIGIN || "http://localhost:" + port)
  .origin;
const secure = site.startsWith("https://");
const host = process.env.HOST || "127.0.0.1";
if (!secure && !["127.0.0.1", "localhost", "::1"].includes(host))
  throw Error("Use an HTTPS APP_ORIGIN before exposing the app.");
const digest = (key: string) => createHash("sha256").update(key).digest("hex");
const token = () => randomBytes(32).toString("hex");
const hash = (pw: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(
      pw,
      salt,
      64,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (e, v) => (e ? reject(e) : resolve(v)),
    ),
  );
const cookie = (key: string) =>
  "lock_session=" +
  key +
  "; HttpOnly; SameSite=Lax; Path=/; Max-Age=" +
  (key ? 2592000 : 0) +
  (secure ? "; Secure" : "");
const buckets = new Map<string, number[]>();
function limit(key: string, max: number) {
  const now = Date.now(),
    recent = (buckets.get(key) || []).filter((t) => t > now - 60000);
  if (recent.length >= max) return true;
  buckets.set(key, [...recent, now]);
  return false;
}
setInterval(() => {
  for (const [k, v] of buckets)
    if (v.at(-1)! < Date.now() - 60000) buckets.delete(k);
}, 60000).unref();
async function login(req: Request, ip: string) {
  if (limit("auth:" + ip, 30))
    return json({ message: "Please wait a minute and try again." }, 429);
  const { handle: raw, password, action, invite } = await req.json();
  const handle = typeof raw === "string" ? raw.toLowerCase().trim() : "";
  if (
    !friends.handlePattern.test(handle) ||
    typeof password !== "string" ||
    password.length < 12 ||
    password.length > 200
  )
    return json(
      {
        message:
          "Use a 3–24 character username and a password of 12–200 characters.",
      },
      400,
    );
  const row = db
    .prepare("SELECT salt,password FROM users WHERE handle=?")
    .get(handle);
  const salt = String(row?.salt ?? token()),
    key = await hash(password, salt);
  if (action === "register") {
    if (process.env.INVITE_CODE && invite !== process.env.INVITE_CODE)
      return json({ message: "Enter the invite code for this server." }, 403);
    if (
      !db
        .prepare(
          "INSERT OR IGNORE INTO users(handle,salt,password) VALUES(?,?,?)",
        )
        .run(handle, salt, key.toString("hex")).changes
    )
      return json({ message: "That username is taken." }, 409);
  } else if (
    action !== "login" ||
    !row ||
    !timingSafeEqual(key, Buffer.from(String(row.password), "hex"))
  )
    return json({ message: "Check your username and password." }, 401);
  const session = token();
  db.prepare("DELETE FROM sessions WHERE expires<=?").run(Date.now());
  db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
    digest(session),
    handle,
    Date.now() + 2592000000,
  );
  const res = json({ handle });
  res.headers.set("Set-Cookie", cookie(session));
  return res;
}
type Route = Partial<
  Record<"GET" | "POST" | "PUT", (req: Request) => Response | Promise<Response>>
>;
const routes: Record<string, Route> = {
  "/api/semester": semester,
  "/api/appearance": appearance,
  "/api/friends": friends,
  "/api/location": location,
  "/api/feeds": feeds,
  "/api/childsmath": childsmath,
  "/api/push": push,
};
const root = new URL("./public/", import.meta.url);
const files = new Set(
  readdirSync(root, { recursive: true }).map(
    (f) => "/" + String(f).replaceAll("\\", "/"),
  ),
);
const mime: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript",
  mjs: "text/javascript",
  css: "text/css",
  woff2: "font/woff2",
  svg: "image/svg+xml",
  png: "image/png",
  webmanifest: "application/manifest+json",
};
export async function route(req: Request, ip = "local") {
  const url = new URL(req.url),
    p = url.pathname === "/" ? "/index.html" : url.pathname;
  if (req.method === "GET" && files.has(p) && mime[p.split(".").pop()!])
    return new Response(
      new Uint8Array(readFileSync(new URL(p.slice(1), root))),
      {
        headers: {
          "Content-Type": mime[p.split(".").pop()!],
          "Cache-Control": "no-cache",
        },
      },
    );
  if (p === "/mcp") {
    const bearer = req.headers
      .get("authorization")
      ?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    const user =
      bearer &&
      db
        .prepare("SELECT handle FROM users WHERE api_key=?")
        .get(digest(bearer));
    if (!user) return json(null, 401);
    if (req.method !== "POST") return json(null, 405);
    return auth.run({ user: String(user.handle), site }, () => mcp.POST(req));
  }
  const origin = req.headers.get("origin");
  const sameOrigin =
    origin === site ||
    (!process.env.APP_ORIGIN && origin === "http://127.0.0.1:" + port);
  if (
    (origin && !sameOrigin) ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    return json(null, 403);
  if (
    req.method !== "GET" &&
    (!sameOrigin ||
      (p !== "/api/appearance" &&
        !req.headers.get("content-type")?.startsWith("application/json")))
  )
    return json(null, 403);
  if (p === "/api/login" && req.method === "POST") return login(req, ip);
  const session = digest(
    req.headers
      .get("cookie")
      ?.match(/(?:^|;\s*)lock_session=([a-f0-9]{64})\b/)?.[1] || "",
  );
  const row = db
    .prepare("SELECT handle FROM sessions WHERE digest=? AND expires>?")
    .get(session, Date.now());
  if (!row) return json({ invite: !!process.env.INVITE_CODE }, 401);
  const user = String(row.handle);
  if (
    req.headers.has("x-lock-account") &&
    req.headers.get("x-lock-account") !== user
  )
    return json(null, 401);
  if (p === "/api/me" && req.method === "GET") return json({ handle: user });
  if (req.method === "POST" && p === "/api/logout") {
    db.prepare("DELETE FROM sessions WHERE digest=?").run(session);
    db.prepare("UPDATE users SET live=0 WHERE handle=?").run(user);
    const res = json({ ok: true });
    res.headers.set("Set-Cookie", cookie(""));
    return res;
  }
  if (req.method === "POST" && p === "/api/token") {
    const { action } = await req.json();
    if (!["create", "revoke"].includes(action)) return json(null, 400);
    const key = action === "create" ? token() : null;
    db.prepare("UPDATE users SET api_key=? WHERE handle=?").run(
      key ? digest(key) : null,
      user,
    );
    return json({ key });
  }
  if (!Object.hasOwn(routes, p)) return json(null, 404);
  if (req.method !== "GET" && req.method !== "PUT" && req.method !== "POST")
    return json(null, 405);
  const fn = routes[p][req.method];
  if (!fn) return json(null, 405);
  if (req.method !== "GET" && limit("write:" + user, 90))
    return json({ message: "Too many changes. Try again shortly." }, 429);
  return auth.run({ user, site }, () => fn(req));
}
export const server = createServer(async (req, res) => {
  try {
    const size = req.url?.startsWith("/api/appearance") ? 5000000 : 2000000;
    const chunks: Buffer[] = [];
    let length = 0;
    for await (const chunk of req) {
      length += chunk.length;
      if (length > size) {
        res.writeHead(413);
        res.end();
        return;
      }
      chunks.push(chunk);
    }
    const headers = new Headers();
    for (const [key, v] of Object.entries(req.headers))
      if (v) headers.set(key, String(v));
    const request = new Request(site + req.url, {
      method: req.method,
      headers,
      body: length ? Buffer.concat(chunks) : undefined,
    });
    const out = await route(request, req.socket.remoteAddress);
    res.writeHead(out.status, {
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=(self)",
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      ...Object.fromEntries(out.headers),
    });
    res.end(Buffer.from(await out.arrayBuffer()));
  } catch {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end('{"message":"Could not process that request."}');
  }
});
if (process.env.NODE_ENV !== "test")
  server.listen(port, host, () => console.log("Lock In at " + site));
