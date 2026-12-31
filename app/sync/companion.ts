import { validPortalQuery } from "@/extension/portal-link";
import { isCourseCode } from "@/extension/course-code";
import {
  providerIdentity,
  identityConfidence,
  stableCourseId,
  type Coverage,
} from "./companion-contract";
import { excludedCourse, itemKey, legacyItemKey } from "@/app/sync/exclusions";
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
  if (raw.schedulePattern && data.nonTeachingDates?.includes(raw.date || ""))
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
  // Only a unique, unclaimed legacy record can adopt a provider identity.
  let old = data.items.filter(
    (i) =>
      i.c === c &&
      i.type === item.type &&
      (i.providerRecordId === item.providerRecordId ||
        (i.providerAliases || []).includes(item.providerRecordId || "") ||
        (!i.providerRecordId &&
          ((i.external === item.external &&
            (!i.url || !item.url || i.url === item.url)) ||
            (i.url && i.url === item.url) ||
            (i.source === item.source &&
              clean(i.title) === clean(item.title) &&
              (item.type !== "Class" || i.date === item.date) &&
              (!i.url || !item.url || i.url === item.url))))),
  );
  if (!old.length && item.schedulePattern && source === "Mosaic") {
    old = data.items.filter(
      (i) =>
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
export function ingestCompanion(data: Data, reports: Report[]) {
  validateReports(reports, 10000);
  const receipts: Receipt[] = [];
  let next = data,
    changed = false;
  for (const report of reports) {
    const beforeCount = next.courses.length;
    for (const code of report.courses || [])
      next = addDiscoveredCourse(next, code);
    const rows = new Map<string, Item | null>();
    let skipped = 0,
      rejected = 0,
      excluded = 0,
      duplicates = 0;
    for (const raw of report.items) {
      try {
        if (
          excludedCourse(next, raw.course) ||
          next.excluded?.includes(next.courses.indexOf(raw.course))
        ) {
          excluded++;
          continue;
        }
        // A new course is only staged for a fully valid, in-term dated record.
        // Undated materials cannot independently create courses.
        const candidate =
          raw?.date && validTermDate(raw.date, next)
            ? addDiscoveredCourse(next, raw.course)
            : next;
        const item = validated(raw, report.source, candidate);
        if (
          candidate.blockedItems?.includes(itemKey(raw.course, item)) ||
          candidate.blockedItems?.includes(legacyItemKey(raw.course, item)) ||
          (item.external && candidate.skipIds?.includes(item.external))
        ) {
          skipped++;
          excluded++;
          continue;
        }
        next = candidate;
        const id = item.providerRecordId!;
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
        } else {
          if (old) duplicates++;
          rows.set(
            id,
            old
              ? {
                  ...item,
                  ...(old.availableSince || item.availableSince
                    ? {
                        availableSince:
                          old.availableSince || item.availableSince,
                      }
                    : {}),
                  ...(old.sourceKey && !item.sourceKey
                    ? {
                        assigned: old.assigned,
                        sourceKey: old.sourceKey,
                        releaseOrigin: old.releaseOrigin,
                      }
                    : {}),
                }
              : item,
          );
        }
      } catch {
        skipped++;
        rejected++;
      }
    }
    const coursesAdded = next.courses.length - beforeCount;
    if (coursesAdded) changed = true;
    const items = [...rows.values()].filter((x): x is Item => !!x);
    const claims = new Map<string, number>();
    for (const i of items) claims.set(i.id, (claims.get(i.id) || 0) + 1);
    for (const i of items)
      if ((claims.get(i.id) || 0) > 1) i.id = crypto.randomUUID();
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
      skipped: report.items.length - items.length,
      excluded,
      rejected,
      duplicates,
      unchanged: Math.max(0, items.length - added - updated - held),
      conflicts: [...rows.values()].filter((i) => i === null).length,
      coverage: report.coverage,
      at: new Date().toISOString(),
    });
  }
  return { data: next, changed, receipts };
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
