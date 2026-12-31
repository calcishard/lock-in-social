import { portalRecord } from "@/extension/record-contract";
import { parseDate } from "@/extension/parser";
import { validPortalQuery } from "@/extension/portal-link";
import { validTermDate, type Data, type Item } from "@/app/model";
import type { CourseRecord } from "@/app/sync/imports";
import { findCourse, normalize } from "@/app/sync/imports";
import { clean, merge } from "@/app/sync/merge";

export const outcomes = [
  "checked",
  "no_courses",
  "sign_in",
  "unavailable",
  "partial",
] as const;
export type ChildsCheck = {
  outcome: (typeof outcomes)[number];
  at: string;
  lastComplete?: string;
  courses: string[];
  added: number;
  updated: number;
  skipped: number;
  received: number;
};
export const childTypes = [
  "Assignment",
  "Test",
  "Midterm",
  "Final",
  "Material",
  "Syllabus",
  "Requirement",
];
export const childKey = (owner: string) => "childsmath:" + owner;

function materialURL(input: string) {
  if (!input) return "";
  const u = new URL(input);
  if (
    u.protocol !== "https:" ||
    ![
      "www.childsmath.ca",
      "childsmath.ca",
      "avenue.cllmcmaster.ca",
      "avenue.mcmaster.ca",
      "ms.mcmaster.ca",
      "math.mcmaster.ca",
    ].includes(u.hostname) ||
    u.username ||
    u.password ||
    u.port ||
    /login|logout|auth|session|token|submit/i.test(u.pathname) ||
    u.hash ||
    (["www.childsmath.ca", "childsmath.ca"].includes(u.hostname) &&
    /\/announce\.php$/i.test(u.pathname)
      ? !validPortalQuery(u, "ChildsMath")
      : [...u.searchParams].some(([key, v]) => {
          return (
            !/^((assign|id|ou|srcou|week|file|module|page))$/i.test(key) ||
            !/^\d{1,9}$/.test(v)
          );
        }))
  )
    throw Error("Use a stable course link.");
  return u.href;
}
function row(input: CourseRecord, allowed: string[], data: Data) {
  const x = {
    ...portalRecord(input),
    notes: input.notes,
    weight: input.weight,
  };
  const catalog = data.courses;
  const c = catalog.indexOf(x.course);
  if (
    c < 0 ||
    !allowed.includes(x.course) ||
    !childTypes.includes(x.type) ||
    typeof x.title !== "string" ||
    !x.title.trim() ||
    x.title.length > 160 ||
    findCourse(x.title, catalog, c) !== c ||
    /\b(tentative|tba|tbd|cancelled|canceled|postponed|estimated)\b/i.test(
      x.title,
    ) ||
    !/^[a-z0-9_.-]{1,90}$/i.test(x.sourceId || "")
  )
    throw Error("Unconfirmed coursework");
  if (x.date && !validTermDate(x.date, data)) throw Error("Invalid deadline");
  if (
    x.assigned &&
    (!validTermDate(x.assigned, { ...data, start: "0001-01-01" }) ||
      !x.date ||
      x.assigned > x.date)
  )
    throw Error("Invalid release");
  if (x.time && !x.date) throw Error("Missing date");
  if (x.weight && !(+x.weight > 0 && +x.weight <= 100))
    throw Error("Invalid weight");
  const url = materialURL(x.url ?? "");
  if (["Material", "Syllabus"].includes(x.type) && !url)
    throw Error("Missing link");
  return normalize(
    {
      course: x.course,
      title: x.title.trim(),
      type: x.type,
      source: "ChildsMath",
      sourceId: x.sourceId,
      date: x.date,
      time: x.time,
      assigned: x.assigned,
      available: x.available,
      availableSince: x.availableSince,
      closingDate: x.closingDate,
      closingTime: x.closingTime,
      weight: x.weight,
      url,
      notes: typeof x.notes === "string" ? x.notes.slice(0, 500) : "",
    },
    data,
  );
}

export function ingestChilds(
  data: Data,
  args: {
    outcome: ChildsCheck["outcome"];
    checkedCourses: string[];
    items: CourseRecord[];
  },
  previous?: ChildsCheck,
  catalog = data.courses,
) {
  const { outcome, checkedCourses, items } = args;
  const canImport = outcome === "checked" || outcome === "partial";
  if (
    !outcomes.includes(outcome) ||
    !Array.isArray(items) ||
    items.length > 100 ||
    !Array.isArray(checkedCourses) ||
    checkedCourses.length > catalog.length ||
    checkedCourses.some((x) => !catalog.includes(x)) ||
    (!canImport && (checkedCourses.length || items.length)) ||
    (outcome === "checked" && !checkedCourses.length)
  )
    throw Error(
      "Report the actual portal status and supported courses checked.",
    );
  const records = new Map<string, Item | null>();
  let skipped = 0;
  for (const x of items) {
    try {
      const i = row(x, checkedCourses, data);
      const key = i.external!;
      const old = records.get(key);
      if (
        old === null ||
        (old &&
          (old.date !== i.date ||
            old.time !== i.time ||
            old.assigned !== i.assigned ||
            old.type !== i.type ||
            old.title !== i.title))
      ) {
        if (old) skipped++;
        skipped++;
        records.set(key, null);
      } else records.set(key, i);
    } catch {
      skipped++;
    }
  }
  const rows = [...records.values()].filter((i): i is Item => !!i);
  const {
    data: next,
    added,
    updated,
    changed,
  } = merge(data, rows, false, catalog);
  const at = new Date().toISOString();
  if (changed) next.sync = at;
  const status: ChildsCheck = {
    at,
    outcome: skipped ? "partial" : outcome,
    courses: [...new Set<string>(checkedCourses)],
    added,
    updated,
    skipped,
    received: items.length,
    lastComplete:
      !skipped && (outcome === "checked" || outcome === "no_courses")
        ? at
        : previous?.lastComplete,
  };
  return { data: next, status };
}

// Manual recovery for copied Important Dates tables. A release is never a deadline.
export function parseImportantDates(raw: string, course: number, data: Data) {
  const courses = data.courses;
  const out: Item[] = [];
  let current = course;
  let columns:
    | { due: number; release: number; close: number; name: number }
    | undefined;
  const cfg = { start: data.start, finish: data.finish, zone: data.zone };
  const readDate = (text: string, release = false, closing = false) =>
    parseDate(
      text
        .replace(/\b(noon|midnight)\b/gi, (m) =>
          m.toLowerCase() === "noon" ? "12:00 pm" : "12:00 am",
        )
        .replace(/\b(\d{1,2})\s*([ap]\.?m\.?)\b/gi, (all, h, am, offset) =>
          text[offset - 1] === ":" ? all : h + ":00 " + am,
        ),
      cfg,
      true,
      release,
      closing,
    );
  for (const line of raw.split(/\r?\n/).slice(0, 2500)) {
    const s = line.trim().replace(/^[•*]\s*/, "");
    if (!s) continue;
    const detected = findCourse(s, courses, current);
    if (!/(?:due|deadline|assignment|midterm|test|quiz)/i.test(s))
      current = detected;
    if (current < 0 || detected !== current) continue;
    const cells = line.split(/\t|\s{3,}/).map((t) => t.trim());
    const dueColumn = cells.findIndex((t) =>
      /^(due( date| time)?|deadline)( (?:&|and) time)?$/i.test(t),
    );
    const closeColumn = cells.findIndex((t) =>
      /^(closes?( date)?|closing date|end date|available until)( (?:&|and) time)?$/i.test(
        t,
      ),
    );
    const releaseColumn = cells.findIndex((t) =>
      /^(assigned|release|open|start|available|posted)( date|s)?$/i.test(t),
    );
    if (
      cells.length > 1 &&
      (dueColumn >= 0 || closeColumn >= 0 || releaseColumn >= 0)
    ) {
      columns = {
        due: dueColumn,
        close: closeColumn,
        release: releaseColumn,
        name: Math.max(
          0,
          cells.findIndex((t) =>
            /^(assignment|item|event|title|name|assessment)$/i.test(t),
          ),
        ),
      };
      continue;
    }
    if (/\b(tba|tbd|tentative|postponed|cancelled|canceled)\b/i.test(s))
      continue;
    let title = "",
      date = "",
      start = "",
      closing = "";
    if (columns && cells.length > 1) {
      title = cells[columns.name] || "";
      date = cells[columns.due] || "";
      start = cells[columns.release] || "";
      closing = cells[columns.close] || "";
    } else {
      const due = s.match(
        /^(.+?)\s*(?:\bdue(?: date)?\b|\bdeadline\b)\s*[:–-]?\s*(.+)$/i,
      );
      const splitClosing = (value: string) =>
        value.split(
          /\b(?:closes?(?: on)?|closing date|available until|end date)\s*[:–-]?\s*/i,
        );
      if (due) {
        [title, start = ""] = due[1].split(
          /\b(?:released?|opens?|assigned|available)\b/i,
        );
        [date, closing = ""] = splitClosing(due[2]);
      } else if (
        !/\b(?:open|available|release|posted|assigned|starts?|closes?|closing|end date)\w*\b/i.test(
          s,
        )
      ) {
        // Important Dates bullets contain a numbered label followed by a
        // colon, and may place the time before the month/day.
        const labelled = s.match(
          /^((?:Assignment|Test|Quiz|Midterm|Final(?: Exam)?|Matlab Lab|Lab)\s*#?\s*\d*)\s*:\s*(.+)$/i,
        );
        if (labelled) [, title, date] = labelled;
        else {
          title = s.split(
            /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d|20\d\d[-/]/i,
          )[0];
          date = s.slice(title.length);
        }
      } else continue;
    }
    if (
      !date ||
      !title ||
      !/(assignment|quiz|lab|midterm|test|final|exam|homework|problem set)/i.test(
        title,
      )
    )
      continue;
    title = title
      .replace(courses[current], "")
      .replace(/[\s:|–(-]+$/, "")
      .trim();
    const d = readDate(date),
      a = start ? readDate(start, true) : null,
      close = closing ? readDate(closing, false, true) : null;
    if (!d || (start && !a) || (closing && !close)) continue;
    const type = /midterm/i.test(title)
      ? "Midterm"
      : /final/i.test(title)
        ? "Final"
        : /quiz|test|exam/i.test(title)
          ? "Test"
          : "Assignment";
    try {
      out.push(
        row(
          {
            course: courses[current],
            title,
            type,
            sourceId: clean(title),
            date: d.date,
            time: d.time,
            assigned: a?.date,
            closingDate: close?.date,
            closingTime: close?.time,
          },
          [courses[current]],
          data,
        ),
      );
    } catch {}
    if (out.length === 100) break;
  }
  return out;
}
