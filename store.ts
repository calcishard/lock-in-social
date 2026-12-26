import { AsyncLocalStorage } from "node:async_hooks";
import { DatabaseSync } from "node:sqlite";
import {
  empty,
  type Data,
  todayISO,
  weekStart,
  types,
  validTermDate,
} from "./model";
import { milestones } from "./achievements";
import { readFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
const path = process.env.LOCKIN_DB || "data/lockin.sqlite";
if (path !== ":memory:")
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
export const db = new DatabaseSync(path);
db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
export const auth = new AsyncLocalStorage<{ user: string; site: string }>();
export const owner = () => auth.getStore()!.user;
export const origin = () => auth.getStore()!.site;
export function json(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
export function secret(k: string) {
  const r = db.prepare("SELECT value FROM private_state WHERE id=?").get(k);
  return r ? JSON.parse(String(r.value)) : null;
}
export function keep(k: string, v: unknown) {
  db.prepare(
    "INSERT INTO private_state VALUES(?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value",
  ).run(k, JSON.stringify(v));
}
export function load(id: string) {
  const row = db.prepare("SELECT * FROM plans WHERE handle=?").get(id);
  const data: Data = row
    ? JSON.parse(String(row.payload))
    : structuredClone(empty);
  data.rooms = Object.keys(secret("rooms:" + id) || {});
  return { data, revision: Number(row?.revision || 0) };
}
export function valid(data: Data) {
  try {
    const n = data.courses.length;
    const validTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
    const date = (v: string) =>
      /^\d{4}-\d{2}-\d{2}$/.test(v) &&
      new Date(v).toISOString().slice(0, 10) === v;
    const str = (s: string, max: number) =>
      typeof s === "string" && s.length <= max;
    const course = (c: number) => Number.isInteger(c) && c >= 0 && c < n;
    const url = (link: string) => !link || /^https?:\/\//i.test(link);
    if (
      !Array.isArray(data.courses) ||
      !n ||
      n > 16 ||
      !data.courses.every((c) => str(c, 40) && c.trim()) ||
      new Set(data.courses.map((c) => c.trim().toLowerCase())).size !== n ||
      !str(data.school, 100) ||
      !str(data.term, 60) ||
      !data.term.trim() ||
      !str(data.zone, 64) ||
      !todayISO(data.zone) ||
      data.names.length !== n ||
      !data.names.every((v) => str(v, 100)) ||
      data.times.length !== n ||
      !data.times.every(validTime) ||
      !Number.isInteger(data.goal) ||
      data.goal < 5 ||
      data.goal > 240 ||
      !validTermDate(data.start, data) ||
      !validTermDate(data.finish, data) ||
      Date.parse(data.finish) - Date.parse(data.start) > 366 * 86400000 ||
      !Object.values(data.links).every((v) => str(v, 2048) && url(v))
    )
      return false;
    if (
      !data.items.every(
        (i) =>
          course(i.c) &&
          types.includes(i.type) &&
          str(i.title, 500) &&
          str(i.id, 500) &&
          (!i.date || date(i.date)) &&
          url(i.url) &&
          Number.isFinite(i.done) &&
          Number.isFinite(i.minutes),
      )
    )
      return false;
    if (
      !Object.entries(data.logs).every(
        ([k, v]) =>
          /^\d{4}-\d{2}-\d{2}-(0|[1-9]\d?)$/.test(k) &&
          date(k.slice(0, 10)) &&
          course(+k.slice(11)) &&
          Number.isInteger(v.mins) &&
          v.mins >= 0 &&
          v.mins <= 1440,
      )
    )
      return false;
    if (
      data.practice &&
      !data.practice.every(
        (q) =>
          course(q.c) &&
          q.options.length >= 2 &&
          q.options.length <= 6 &&
          q.options[q.correct],
      )
    )
      return false;
    return (
      !data.attempts ||
      data.attempts.every(
        (a) =>
          course(a.c) &&
          date(a.day) &&
          a.total >= 1 &&
          a.total <= 30 &&
          a.right <= a.total,
      )
    );
  } catch {
    return false;
  }
}
export function write(id: string, revision: number, data: Data) {
  if (!valid(data)) throw Error("Check your courses, dates and study goals.");
  db.exec("BEGIN IMMEDIATE");
  try {
    const old = load(id);
    if (old.revision !== revision) {
      db.exec("ROLLBACK");
      return;
    }
    // Awards are assigned here. A stale tab can never erase a medal.
    data.earned = old.data.earned || {};
    const day = todayISO(data.zone);
    const { awards, level, weekly, streak } = milestones(data, day);
    data.earned = awards;
    const raw = JSON.stringify({ ...data, rooms: undefined });
    if (Buffer.byteLength(raw) > 1900000) throw Error("Planner limit reached");
    db.prepare(
      "INSERT INTO plans VALUES(?,?,?) ON CONFLICT(handle) DO UPDATE SET payload=excluded.payload,revision=excluded.revision",
    ).run(id, revision + 1, raw);
    db.prepare("UPDATE users SET activity=? WHERE handle=?").run(
      JSON.stringify({
        awards,
        level,
        weekly,
        streak,
        day,
        week: weekStart(day),
        zone: data.zone,
      }),
      id,
    );
    db.exec("COMMIT");
    return { revision: revision + 1 };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function connected(a: string, b: string) {
  return (
    a === b ||
    !!db
      .prepare("SELECT 1 FROM connections WHERE a=? AND b=? AND accepted=1")
      .get(...[a, b].sort())
  );
}
