import { courseKey } from "@/app/sync/exclusions";
import { todayISO } from "@/app/dates";
import { types, statuses, validTermDate, type Data } from "@/app/model";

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
    const url = (link: string) => {
      if (link === "") return true;
      if (!str(link, 2048)) return false;
      try {
        const parsed = new URL(link);
        return (
          ["https:", "http:"].includes(parsed.protocol) &&
          !parsed.username &&
          !parsed.password
        );
      } catch {
        return false;
      }
    };
    const record = (value: unknown) =>
      !!value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value).every(
        (key) => !["__proto__", "prototype", "constructor"].includes(key),
      );
    const percentage = (v: string | undefined) =>
      v === undefined ||
      v === "" ||
      (typeof v === "string" &&
        /^\d+(\.\d+)?$/.test(v) &&
        +v >= 0 &&
        +v <= 100);
    const optionalString = (v: string | undefined, max: number) =>
      v === undefined || str(v, max);
    if (
      (data.blockedCourses !== undefined &&
        (!Array.isArray(data.blockedCourses) ||
          data.blockedCourses.length > 200 ||
          !data.blockedCourses.every((c) => str(c, 40)))) ||
      (data.blockedItems !== undefined &&
        (!Array.isArray(data.blockedItems) ||
          data.blockedItems.length > 20000 ||
          !data.blockedItems.every((k) => str(k, 4096)))) ||
      (data.useAcademicCalendar !== undefined &&
        typeof data.useAcademicCalendar !== "boolean") ||
      (data.nonTeachingDates !== undefined &&
        (!Array.isArray(data.nonTeachingDates) ||
          data.nonTeachingDates.length > 100 ||
          !data.nonTeachingDates.every(
            (d) =>
              typeof d === "string" &&
              date(d) &&
              d >= data.start &&
              d <= data.finish,
          ))) ||
      (data.skipIds !== undefined &&
        (!Array.isArray(data.skipIds) ||
          data.skipIds.length > 20000 ||
          !data.skipIds.every((k) => str(k, 4096)))) ||
      (data.budget !== undefined &&
        (!Number.isInteger(data.budget) ||
          data.budget < 5 ||
          data.budget > 720)) ||
      (data.archivedCourses !== undefined &&
        (!Array.isArray(data.archivedCourses) ||
          !data.archivedCourses.every(course))) ||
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
      (!n && data.autoCourses !== true) ||
      (data.autoCourses !== undefined &&
        typeof data.autoCourses !== "boolean") ||
      n > 16 ||
      !data.courses.every((c) => str(c, 40) && c.trim()) ||
      new Set(data.courses.map(courseKey)).size !== n ||
      !str(data.school, 100) ||
      !str(data.term, 60) ||
      (data.portalTerm !== undefined &&
        !/^20\d{2} (Winter|Fall|Spring\/Summer)$/.test(data.portalTerm)) ||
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
      !record(data.links) ||
      !record(data.logs) ||
      !Object.values(data.links).every((v) => str(v, 2048) && url(v))
    )
      return false;
    if (
      !Array.isArray(data.items) ||
      data.items.length > 10000 ||
      new Set(data.items.map((i) => i.id)).size !== data.items.length ||
      !data.items.every(
        (i) =>
          course(i.c) &&
          types.includes(i.type) &&
          str(i.title, 500) &&
          str(i.id, 500) &&
          !!i.id &&
          statuses(i.type).includes(i.status) &&
          str(i.notes, 20000) &&
          str(i.source, 300) &&
          str(i.date, 10) &&
          (!i.date || date(i.date)) &&
          str(i.assigned, 10) &&
          (!i.assigned || date(i.assigned)) &&
          (i.releaseOrigin === undefined ||
            ["manual", "portal", "unknown"].includes(i.releaseOrigin)) &&
          (i.firstSeen === undefined || date(i.firstSeen)) &&
          (i.availableSince === undefined || date(i.availableSince)) &&
          (i.closingDate === undefined || date(i.closingDate)) &&
          (i.closingTime === undefined ||
            i.closingTime === "" ||
            validTime(i.closingTime)) &&
          optionalString(i.calendarOccurrence, 32) &&
          (i.schedulePattern === undefined ||
            typeof i.schedulePattern === "boolean") &&
          str(i.prep, 10) &&
          (!i.prep || date(i.prep)) &&
          str(i.time, 5) &&
          (!i.time || validTime(i.time)) &&
          optionalString(i.end, 5) &&
          (!i.end || validTime(i.end)) &&
          percentage(i.weight) &&
          percentage(i.score) &&
          optionalString(i.external, 2048) &&
          optionalString(i.providerRecordId, 4096) &&
          optionalString(i.sourceKey, 2048) &&
          (i.prepMode === undefined ||
            ["auto", "custom"].includes(i.prepMode)) &&
          url(i.url) &&
          Number.isFinite(i.done) &&
          i.done >= 0 &&
          i.done <= 1000000 &&
          Number.isFinite(i.minutes) &&
          i.minutes >= 0 &&
          i.minutes <= 1000000,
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
          v.mins <= 1440 &&
          typeof v.reviewed === "boolean" &&
          str(v.notes, 20000) &&
          optionalString(v.time, 5) &&
          (!v.time || validTime(v.time)),
      )
    )
      return false;
    if (
      data.practice &&
      !data.practice.every(
        (q) =>
          course(q.c) &&
          str(q.q, 5000) &&
          str(q.why, 5000) &&
          Array.isArray(q.options) &&
          q.options.every((o) => str(o, 2000)) &&
          Number.isInteger(q.correct) &&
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
          Number.isInteger(a.total) &&
          Number.isInteger(a.right) &&
          a.right >= 0 &&
          a.total >= 1 &&
          a.total <= 30 &&
          a.right <= a.total,
      )
    );
  } catch {
    return false;
  }
}
