import { todayISO } from "@/app/dates";
import { types, validTermDate, type Data } from "@/app/model";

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
      (data.budget !== undefined &&
        (!Number.isInteger(data.budget) ||
          data.budget < 5 ||
          data.budget > 720)) ||
      (data.excluded !== undefined &&
        (!Array.isArray(data.excluded) || !data.excluded.every(course))) ||
      (data.conflicts !== undefined &&
        (!Array.isArray(data.conflicts) ||
          data.conflicts.length > 150 ||
          !data.conflicts.every(
            (q) =>
              course(q.incoming.c) &&
              url(q.incoming.url) &&
              date(q.incoming.date),
          ))) ||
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
