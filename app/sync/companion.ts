import { validPortalQuery } from "@/extension/portal-link";
import { isCourseCode } from "@/extension/course-code";
import { excludedCourse, itemKey } from "@/app/sync/exclusions";
import { defaultTimes } from "@/app/planner/study-plan";
import { type Data, type Item, isWork, validTermDate } from "@/app/model";
import { normalize, type CourseRecord } from "@/app/sync/imports";
import { clean, merge } from "@/app/sync/merge";
import { recordImport } from "@/app/sync/sync-history";

export const sources = ["Avenue", "Mosaic", "ChildsMath"] as const;
export type Source = (typeof sources)[number];
export type Outcome = "partial" | "open_required" | "sign_in" | "unavailable";
export type Report = {
  source: Source;
  outcome: Outcome;
  items: CourseRecord[];
  courses?: string[];
};
export type Receipt = {
  source: Source;
  outcome: Outcome;
  received: number;
  coursesAdded?: number;
  added: number;
  updated: number;
  held: number;
  skipped: number;
  at: string;
  pending?: number;
};

const host: Record<Source, string[]> = {
  Avenue: ["avenue.cllmcmaster.ca", "avenue.mcmaster.ca"],
  Mosaic: [
    "csprd.mcmaster.ca",
    "mosaic.mcmaster.ca",
    "mytimetable.mcmaster.ca",
    "timetabletooutlook.mcmaster.ca",
  ],
  ChildsMath: ["www.childsmath.ca", "childsmath.ca"],
};
const safeID = /^[a-z0-9_.-]{1,100}$/i;
const time = /^([01]\d|2[0-3]):[0-5]\d$/;
const types = [
  "Assignment",
  "Test",
  "Midterm",
  "Final",
  "Material",
  "Syllabus",
  "Class",
  "Requirement",
];

// Only stable links to the named portal, never query/session credentials.
export function stableLink(value: unknown, source: Source) {
  if (value === undefined || value === "") return "";
  if (typeof value !== "string" || value.length > 2048)
    throw Error("Invalid link");
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    !host[source].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    /login|logout|auth|session|token|attempt|submit|question/i.test(
      url.pathname,
    )
  )
    throw Error("Invalid link");
  if (url.hash || !validPortalQuery(url, source)) throw Error("Unstable link");
  return url.href;
}
export function validated(raw: CourseRecord, source: Source, data: Data): Item {
  if (
    !raw ||
    typeof raw.course !== "string" ||
    typeof raw.title !== "string" ||
    !raw.title.trim() ||
    raw.title.length > 160 ||
    !types.includes(raw.type) ||
    !safeID.test(raw.sourceId ?? "") ||
    /\b(tba|tbd|tentative|cancelled|canceled|postponed)\b/i.test(raw.title)
  )
    throw Error("Unconfirmed record");
  const c = data.courses.indexOf(raw.course);
  if (
    c < 0 ||
    data.excluded?.includes(c) ||
    excludedCourse(data, raw.course) ||
    (source === "Mosaic" ? raw.type !== "Class" : raw.type === "Class")
  )
    throw Error("Unmatched course");
  if ((isWork(raw.type) || raw.type === "Class") && !raw.date)
    throw Error("No date");
  if (raw.date && !validTermDate(raw.date, data)) throw Error("Other term");
  if (
    raw.assigned &&
    (!raw.date ||
      raw.assigned > raw.date ||
      !/^\d{4}-\d{2}-\d{2}$/.test(raw.assigned))
  )
    throw Error("Invalid release");
  if (
    (raw.time && (!raw.date || !time.test(raw.time))) ||
    (raw.end && !time.test(raw.end))
  )
    throw Error("Invalid time");
  const url = stableLink(raw.url, source);
  if (["Material", "Syllabus"].includes(raw.type) && !url)
    throw Error("Missing material link");
  const item = normalize(
    {
      course: raw.course,
      title: raw.title.trim(),
      type: raw.type,
      source,
      sourceId: "companion-" + raw.sourceId,
      date: raw.date,
      time: raw.time,
      end: raw.end,
      assigned: raw.assigned,
      room:
        typeof raw.room === "string" && raw.type === "Class"
          ? raw.room.slice(0, 100)
          : undefined,
      url,
    },
    data,
  );
  // Match an already imported entry only if the candidate is unambiguous.
  // Preserve established external identity and richer links.
  const old = data.items.filter(
    (i) =>
      i.c === c &&
      i.type === item.type &&
      (i.external === item.external ||
        (clean(i.title) === clean(item.title) &&
          (item.type !== "Class" || i.date === item.date))),
  );
  if (old.length > 1) throw Error("Ambiguous duplicate");
  if (old.length === 1 && old[0].date === item.date && !item.time)
    item.time = old[0].time;
  if (old.length === 1 && old[0].external !== item.external) {
    if (old[0].external) item.external = old[0].external;
    if (old[0].url) item.url = old[0].url;
  }
  return item;
}

export function addDiscoveredCourse(data: Data, code: string): Data {
  if (
    !data.autoCourses ||
    typeof code !== "string" ||
    !isCourseCode(code) ||
    excludedCourse(data, code) ||
    data.courses.length >= 16 ||
    data.courses.some(
      (c) => c.toUpperCase().replace(/\s+/g, "") === code.replace(/\s+/g, ""),
    )
  )
    return data;
  const courses = [...data.courses, code];
  return {
    ...data,
    courses,
    names: [...data.names, ""],
    times: defaultTimes(courses.length, data.goal).map((t, i) =>
      data.customTimes ? data.times[i] || t : t,
    ),
    daily: undefined,
  };
}
export function ingestCompanion(data: Data, reports: Report[]) {
  validateReports(reports);
  const receipts: Receipt[] = [];
  let next = data,
    changed = false;
  for (const report of reports) {
    const beforeCount = next.courses.length;
    for (const code of report.courses || [])
      next = addDiscoveredCourse(next, code);
    const rows = new Map<string, Item | null>();
    let skipped = 0;
    for (const raw of report.items) {
      try {
        // A new course is only staged for a fully valid, in-term dated record.
        // Undated materials cannot independently create courses.
        const candidate =
          raw?.date && validTermDate(raw.date, next)
            ? addDiscoveredCourse(next, raw.course)
            : next;
        const item = validated(raw, report.source, candidate);
        if (
          candidate.blockedItems?.includes(itemKey(raw.course, item)) ||
          (item.external && candidate.skipIds?.includes(item.external))
        ) {
          skipped++;
          continue;
        }
        next = candidate;
        const id = item.external!;
        const old = rows.get(id);
        if (
          old === null ||
          (old &&
            (old.date !== item.date ||
              old.time !== item.time ||
              old.title !== item.title ||
              old.end !== item.end))
        ) {
          rows.set(id, null);
          skipped++;
        } else rows.set(id, item);
      } catch {
        skipped++;
      }
    }
    const coursesAdded = next.courses.length - beforeCount;
    if (coursesAdded) changed = true;
    const items = [...rows.values()].filter((x): x is Item => !!x);
    const result = merge(next, items);
    const { added, updated, held } = result;
    if (result.changed) {
      next =
        added || updated || held
          ? recordImport(
              result.data,
              report.source + " · Companion",
              added,
              updated,
              held,
            )
          : result.data;
      changed = true;
    }
    receipts.push({
      source: report.source,
      outcome: report.outcome,
      received: report.items.length,
      coursesAdded,
      added,
      updated,
      held,
      skipped,
      at: new Date().toISOString(),
    });
  }
  return { data: next, changed, receipts };
}

export function validateReports(reports: Report[]) {
  if (
    !Array.isArray(reports) ||
    reports.length > 3 ||
    new Set(reports.map((r) => r?.source)).size !== reports.length
  )
    throw Error("Invalid report");
  for (const report of reports) {
    if (
      !sources.includes(report.source) ||
      !["partial", "open_required", "sign_in", "unavailable"].includes(
        report.outcome,
      ) ||
      !Array.isArray(report.items) ||
      report.items.length > 400 ||
      (report.courses !== undefined &&
        (!Array.isArray(report.courses) ||
          report.courses.length > 16 ||
          !report.courses.every(
            (c) => typeof c === "string" && isCourseCode(c),
          ))) ||
      (report.outcome !== "partial" &&
        (report.items.length || report.courses?.length))
    )
      throw Error("Invalid report");
  }
}
