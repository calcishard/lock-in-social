import {
  observationKey,
  observedMetadata,
  portalRecord,
} from "@/extension/record-contract";
import type { Data } from "@/app/model";
import { validTermDate } from "@/app/model";
import {
  addDiscoveredCourse,
  sources,
  validateReports,
  validated,
  type Report,
  type Receipt,
} from "./companion-records";
import { excludedCourse, itemKey, legacyItemKey } from "./exclusions";
import { sourceState, termScope } from "./companion-contract";
import type { CourseRecord } from "./imports";

export type Draft = {
  id: string;
  term: string;
  configVersion?: number;
  reports: Report[];
};
export const semesterKey = termScope;
export const needsReview = (data: Data) =>
  !!data.companionDraft?.reports.some(
    (r) => r.outcome === "partial" && (r.items.length || r.courses?.length),
  ) ||
  (data.companionSources
    ? !Object.values(data.companionSources).some(
        (s) => s.approvedCourses.length,
      )
    : !data.items.some((i) => i.external?.includes("|companion-")));
export const reviewKey = (row: CourseRecord) => itemKey(row.course, row);
export function reviewCourses(draft: Draft) {
  return [
    ...new Set(
      draft.reports
        .filter((r) => r.outcome === "partial")
        .flatMap((r) => [
          ...(r.courses || []),
          ...r.items.map((i) => i.course),
        ]),
    ),
  ].sort();
}
export function stageCompanion(data: Data, reports: Report[]) {
  validateReports(reports, 10000);
  const term = semesterKey(data);
  const previous =
    data.companionDraft?.term === term &&
    data.companionDraft.configVersion === data.syncConfigVersion
      ? data.companionDraft
      : undefined;
  const staged = new Map(previous?.reports.map((r) => [r.source, r]));
  let candidate = data;
  for (const c of previous ? reviewCourses(previous) : [])
    candidate = addDiscoveredCourse(candidate, c, true);
  for (const r of reports)
    for (const c of r.courses || [])
      candidate = addDiscoveredCourse(candidate, c, true);
  const states = { ...data.companionSources };
  const receipts: Receipt[] = [];
  for (const r of reports) {
    const at = new Date().toISOString();
    const attempt = { outcome: r.outcome, at, coverage: r.coverage };
    const before = sourceState(data, r.source);
    states[r.source] = {
      ...before,
      currentAttempt: attempt,
      ...(r.outcome === "partial" ? { lastUsable: attempt } : {}),
    };
    const rows = new Map<string, CourseRecord>();
    const old = staged.get(r.source);
    if (r.outcome === "partial") {
      let excluded = 0,
        rejected = 0,
        duplicates = 0;
      const earlier = new Map<string, CourseRecord[]>();
      for (const row of old?.items || []) {
        const key = reviewKey(row);
        earlier.set(key, [...(earlier.get(key) || []), row]);
      }
      for (const row of r.items) {
        try {
          if (
            excludedCourse(data, row.course) ||
            data.excluded?.includes(data.courses.indexOf(row.course))
          ) {
            excluded++;
            continue;
          }
          const next =
            row.date && validTermDate(row.date, candidate)
              ? addDiscoveredCourse(candidate, row.course, true)
              : candidate;
          const i = validated(row, r.source, next);
          if (
            data.blockedItems?.includes(itemKey(row.course, i)) ||
            data.blockedItems?.includes(legacyItemKey(row.course, i)) ||
            (i.external && data.skipIds?.includes(i.external))
          ) {
            excluded++;
            continue;
          }
          candidate = next;
          const clean: CourseRecord = {
            ...portalRecord({
              ...row,
              title: i.title,
              type: i.type,
              date: i.date || undefined,
              time: i.time || undefined,
              end: i.end || undefined,
              availableSince: i.availableSince,
              closingDate: i.closingDate,
              closingTime: i.closingTime,
              room: i.room || undefined,
              url: i.url || undefined,
            }),
            providerRecordId: i.providerRecordId,
          };
          const k = JSON.stringify([reviewKey(clean), observationKey(clean)]);
          const prior = earlier.get(reviewKey(clean)) || [];
          const priorMatch =
            prior.find((x) => observationKey(x) === observationKey(clean)) ||
            (prior.length === 1 ? prior[0] : undefined);
          if (rows.has(k)) duplicates++;
          const retained = { ...clean, ...observedMetadata(priorMatch, clean) };
          rows.set(k, {
            ...retained,
            ...observedMetadata(rows.get(k), retained),
          });
        } catch {
          rejected++;
        }
      }
      const observed = rows.size;
      const counts = new Map<string, number>();
      for (const row of rows.values())
        counts.set(reviewKey(row), (counts.get(reviewKey(row)) || 0) + 1);
      const conflicts = [...counts.values()]
        .filter((n) => n > 1)
        .reduce((sum, n) => sum + n, 0);
      const seen = new Set([...rows.values()].map(reviewKey));
      for (const row of old?.items || []) {
        if (seen.has(reviewKey(row))) continue;
        if (
          data.blockedItems?.includes(reviewKey(row)) ||
          data.blockedItems?.includes(legacyItemKey(row.course, row)) ||
          data.archivedCourses?.includes(data.courses.indexOf(row.course))
        )
          continue;
        rows.set(JSON.stringify([reviewKey(row), observationKey(row)]), row);
      }
      // A previously staged, unselected source may still offer a course
      // excluded by another source. Retain that preview (not a new import);
      // only explicit approval can remove the global exclusion.
      const earlierCourses = new Set([
        ...(old?.courses || []),
        ...(old?.items || []).map((i) => i.course),
      ]);
      const courses = [
        ...new Set(
          [...(r.courses || []), ...(old?.courses || []), ...rows.values()].map(
            (c) => (typeof c === "string" ? c : c.course),
          ),
        ),
      ].filter(
        (c) =>
          !data.archivedCourses?.includes(data.courses.indexOf(c)) &&
          (earlierCourses.has(c) ||
            (!excludedCourse(data, c) &&
              candidate.courses.includes(c) &&
              !data.excluded?.includes(data.courses.indexOf(c)))),
      );
      staged.set(r.source, { ...r, items: [...rows.values()], courses });
      receipts.push({
        source: r.source,
        outcome: r.outcome,
        received: r.items.length,
        added: 0,
        updated: 0,
        held: 0,
        skipped: r.items.length - observed,
        rejected,
        excluded,
        duplicates,
        pending: rows.size,
        conflicts,
        at,
        coverage: r.coverage,
      });
    } else {
      // A failed attempt is visible, but never replaces the last usable snapshot.
      if (!old) staged.set(r.source, r);
      receipts.push({
        source: r.source,
        outcome: r.outcome,
        received: 0,
        added: 0,
        updated: 0,
        held: 0,
        skipped: 0,
        at,
        coverage: r.coverage,
      });
    }
  }
  for (const receipt of receipts)
    states[receipt.source] = {
      ...states[receipt.source]!,
      lastReceipt: receipt,
    };
  const all = sources.flatMap((s) => (staged.has(s) ? [staged.get(s)!] : []));
  const changed =
    !previous || JSON.stringify(previous.reports) !== JSON.stringify(all);
  return {
    data: {
      ...data,
      companionSources: states,
      companionDraft: changed
        ? {
            id: crypto.randomUUID(),
            term,
            configVersion: data.syncConfigVersion,
            reports: all,
          }
        : previous,
    },
    changed: true,
    receipts,
  };
}
