import { effectiveNonTeachingDates } from "@/app/academic-calendar/integration";
import { portalRecord } from "@/extension/record-contract";
import { validPortalQuery } from "@/extension/portal-link";
import { isCourseCode } from "@/extension/course-code";
import {
  providerIdentity,
  identityConfidence,
  stableCourseId,
  type Coverage,
} from "./companion-contract";
import { excludedCourse } from "@/app/sync/exclusions";
import { defaultTimes } from "@/app/planner/study-plan";
import { type Data, type Item, isWork, validTermDate } from "@/app/model";
import { normalize, type CourseRecord } from "@/app/sync/imports";
import { clean } from "@/app/sync/merge";

export const sources = ["Avenue", "Mosaic", "ChildsMath"] as const;
export type Source = (typeof sources)[number];
export type Outcome = "partial" | "open_required" | "sign_in" | "unavailable";
export type Report = {
  source: Source;
  outcome: Outcome;
  items: CourseRecord[];
  courses?: string[];
  coverage?: Coverage;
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
  coverage?: Coverage;
  scanId?: string;
  sequence?: number;
  final?: boolean;
  conflicts?: number;
  rejected?: number;
  excluded?: number;
  unchanged?: number;
  duplicates?: number;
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
export function validated(row: CourseRecord, source: Source, data: Data): Item {
  const raw = portalRecord(row);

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
  if (
    raw.schedulePattern &&
    effectiveNonTeachingDates(data).includes(raw.date || "")
  )
    throw Error("Non-teaching date");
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
      available: raw.available === true,
      availableSince: raw.availableSince,
      closingDate: raw.closingDate,
      closingTime: raw.closingTime,
      schedulePattern: raw.schedulePattern === true,
      room:
        typeof raw.room === "string" && raw.type === "Class"
          ? raw.room.slice(0, 100)
          : undefined,
      url,
    },
    data,
  );
  item.providerRecordId = providerIdentity(data, source, { ...raw, url });
  item.providerConfidence = identityConfidence(source, { ...raw, url });
  // Existing provider aliases are authoritative. A legacy match needs
  // imported provenance from this portal, not merely a shared course URL.
  const material = ["Material", "Syllabus"].includes(item.type);
  const sameProvider = data.items.filter(
    (i) =>
      i.c === c &&
      i.type === item.type &&
      (i.providerRecordId === item.providerRecordId ||
        (i.providerAliases || []).includes(item.providerRecordId || "")),
  );
  let old = sameProvider.length
    ? sameProvider
    : data.items.filter(
        (i) =>
          i.c === c &&
          i.type === item.type &&
          i.imported === true &&
          i.source === source &&
          !i.providerRecordId &&
          (material
            ? !!i.url && i.url === item.url
            : i.external === item.external ||
              (!!i.external?.includes("|companion-") &&
                clean(i.title) === clean(item.title) &&
                i.date === item.date &&
                i.time === item.time &&
                (!i.url || !item.url || i.url === item.url))),
      );
  if (!old.length && item.schedulePattern && source === "Mosaic") {
    old = data.items.filter(
      (i) =>
        i.imported === true &&
        !i.providerRecordId &&
        i.source === source &&
        i.c === c &&
        i.type === "Class" &&
        !i.schedulePattern &&
        i.title === item.title &&
        i.date === item.date &&
        i.time === item.time,
    );
  }
  if (old.length === 1) {
    item.id = old[0].id;
    if (
      old[0].providerRecordId &&
      old[0].providerRecordId !== item.providerRecordId
    ) {
      item.providerAliases = [
        ...new Set([...(old[0].providerAliases || []), item.providerRecordId!]),
      ];
      item.providerRecordId = old[0].providerRecordId;
    }
    if (old[0].date === item.date && !item.time) item.time = old[0].time;
  }
  return item;
}

export function addDiscoveredCourse(
  data: Data,
  code: string,
  preview = false,
): Data {
  if (
    !data.autoCourses ||
    typeof code !== "string" ||
    !isCourseCode(code) ||
    excludedCourse(data, code) ||
    (!preview && data.courses.length >= 16) ||
    data.courses.some(
      (c) => c.toUpperCase().replace(/\s+/g, "") === code.replace(/\s+/g, ""),
    )
  )
    return data;
  const courses = [...data.courses, code];
  return {
    ...data,
    courses,
    courseIds: [
      ...data.courses.map((c) => stableCourseId(data, c)),
      stableCourseId(data, code),
    ],
    names: [...data.names, ""],
    times: defaultTimes(courses.length, data.goal).map((t, i) =>
      data.customTimes ? data.times[i] || t : t,
    ),
    daily: undefined,
  };
}
export function validateReports(reports: Report[], maxRows = 400) {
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
      report.items.length > maxRows ||
      (report.courses !== undefined &&
        (!Array.isArray(report.courses) ||
          report.courses.length > 400 ||
          !report.courses.every(
            (c) => typeof c === "string" && isCourseCode(c),
          ))) ||
      (report.outcome !== "partial" &&
        (report.items.length || report.courses?.length))
    )
      throw Error("Invalid report");
  }
}
