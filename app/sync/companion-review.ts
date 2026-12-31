import type { Data } from "@/app/model";
import { validTermDate } from "@/app/model";
import {
  addDiscoveredCourse,
  ingestCompanion,
  sources,
  validateReports,
  validated,
  type Report,
  type Receipt,
} from "@/app/sync/companion";
import { excludedCourse, itemKey } from "@/app/sync/exclusions";
import type { CourseRecord } from "@/app/sync/imports";

export type Draft = { id: string; term: string; reports: Report[] };
export const semesterKey = (data: Data) => data.start + "/" + data.finish;
export function needsReview(data: Data) {
  if (data.companionReviewed)
    return data.companionReviewed !== semesterKey(data);
  // Existing installations already using Companion keep their current workflow.
  return !data.items.some(
    (i) =>
      i.external?.includes("|companion-") &&
      (!i.date || validTermDate(i.date, data)),
  );
}
export const reviewKey = (row: CourseRecord) => itemKey(row.course, row);
export function reviewCourses(draft: Draft) {
  return [
    ...new Set(
      draft.reports.flatMap((r) => [
        ...(r.courses || []),
        ...r.items.map((i) => i.course),
      ]),
    ),
  ].sort();
}
export function stageCompanion(data: Data, reports: Report[]) {
  validateReports(reports);
  const term = semesterKey(data);
  const previous =
    data.companionDraft?.term === term ? data.companionDraft : undefined;
  const staged = new Map(previous?.reports.map((r) => [r.source, r]));
  let candidate = data;
  for (const c of previous ? reviewCourses(previous) : [])
    candidate = addDiscoveredCourse(candidate, c);
  for (const r of reports)
    for (const c of r.courses || [])
      candidate = addDiscoveredCourse(candidate, c);
  const receipts: Receipt[] = [];
  for (const r of reports) {
    const rows = new Map<string, CourseRecord>();
    for (const row of r.items) {
      try {
        const next =
          row.date && validTermDate(row.date, candidate)
            ? addDiscoveredCourse(candidate, row.course)
            : candidate;
        const i = validated(row, r.source, next);
        if (
          data.blockedItems?.includes(reviewKey(row)) ||
          (i.external && data.skipIds?.includes(i.external))
        )
          continue;
        candidate = next;
        // Store only fields explicitly accepted by the normal importer.
        const clean: CourseRecord = {
          course: row.course,
          title: i.title,
          type: i.type,
          sourceId: row.sourceId,
          date: i.date || undefined,
          time: i.time || undefined,
          end: i.end || undefined,
          assigned: row.assigned || undefined,
          room: i.room || undefined,
          url: i.url || undefined,
        };
        rows.set(
          JSON.stringify([
            reviewKey(clean),
            clean.sourceId,
            clean.date,
            clean.time,
          ]),
          clean,
        );
      } catch {
        /* Unconfirmed records never enter the review queue. */
      }
    }
    const courses = (r.courses || []).filter(
      (c) =>
        !excludedCourse(data, c) &&
        candidate.courses.includes(c) &&
        !data.excluded?.includes(data.courses.indexOf(c)),
    );
    const observed = rows.size;
    // A partial scan cannot prove a previously staged item was removed.
    // Replace observed identities (including date changes), retain unseen ones.
    // Classes use one identity per actual occurrence.
    const identity = (row: CourseRecord) =>
      JSON.stringify([
        row.course,
        row.type,
        row.sourceId,
        row.type === "Class" ? row.date : undefined,
      ]);
    const old = staged.get(r.source);
    if (r.outcome === "partial" && old) {
      const seen = new Set([...rows.values()].map(identity));
      for (const row of old.items) {
        if (rows.size >= 400 || seen.has(identity(row))) continue;
        try {
          const i = validated(row, r.source, candidate);
          if (
            data.blockedItems?.includes(reviewKey(row)) ||
            (i.external && data.skipIds?.includes(i.external))
          )
            continue;
          rows.set(
            JSON.stringify([reviewKey(row), row.sourceId, row.date, row.time]),
            row,
          );
        } catch {
          /* Excluded or invalid prior record. */
        }
      }
      for (const c of old.courses || []) {
        if (courses.length >= 16) break;
        if (
          !courses.includes(c) &&
          !excludedCourse(data, c) &&
          candidate.courses.includes(c) &&
          !data.excluded?.includes(data.courses.indexOf(c))
        )
          courses.push(c);
      }
    }
    const report: Report = {
      source: r.source,
      outcome: r.outcome,
      courses,
      items: [...rows.values()],
    };
    // An unavailable recheck must not erase previously captured records.
    if (r.outcome === "partial" || !staged.has(r.source))
      staged.set(r.source, report);
    receipts.push({
      source: r.source,
      outcome: r.outcome,
      received: r.items.length,
      added: 0,
      updated: 0,
      held: 0,
      skipped: r.items.length - observed,
      pending: rows.size,
      at: new Date().toISOString(),
    });
  }
  const all = sources.flatMap((s) => (staged.has(s) ? [staged.get(s)!] : []));
  const changed =
    !previous || JSON.stringify(previous.reports) !== JSON.stringify(all);
  return {
    data: changed
      ? {
          ...data,
          companionDraft: { id: crypto.randomUUID(), term, reports: all },
        }
      : data,
    changed,
    receipts,
  };
}

export function approveCompanion(
  data: Data,
  id: string,
  omitCourses: string[],
  omitItems: string[],
) {
  const draft = data.companionDraft;
  if (
    !draft ||
    draft.id !== id ||
    draft.term !== semesterKey(data) ||
    !needsReview(data)
  )
    throw Error("The import preview changed. Review the latest scan.");
  if (draft.reports.length < sources.length)
    throw Error("Wait for all portals to finish checking.");
  const codes = reviewCourses(draft);
  const keys = new Set(draft.reports.flatMap((r) => r.items.map(reviewKey)));
  if (
    !Array.isArray(omitCourses) ||
    omitCourses.some((c) => !codes.includes(c)) ||
    !Array.isArray(omitItems) ||
    omitItems.some((k) => !keys.has(k))
  )
    throw Error("Invalid review choices.");
  const excluded = new Set(omitCourses);
  const skipped = new Set(omitItems);
  const base = {
    ...data,
    companionReviewed: semesterKey(data),
    companionDraft: undefined,
    blockedCourses: [
      ...new Set([...(data.blockedCourses || []), ...omitCourses]),
    ],
    blockedItems: [...new Set([...(data.blockedItems || []), ...omitItems])],
    excluded: [
      ...new Set([
        ...(data.excluded || []),
        ...omitCourses
          .map((c) => data.courses.indexOf(c))
          .filter((i) => i >= 0),
      ]),
    ],
  };
  return ingestCompanion(
    base,
    draft.reports.map((r) => ({
      ...r,
      courses: [
        ...new Set([
          ...(r.courses || []),
          ...r.items
            .filter((i) => !skipped.has(reviewKey(i)))
            .map((i) => i.course),
        ]),
      ].filter((c) => !excluded.has(c)),
      items: r.items.filter(
        (i) => !excluded.has(i.course) && !skipped.has(reviewKey(i)),
      ),
    })),
  );
}
