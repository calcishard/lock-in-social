import type { Data } from "@/app/model";
import { validTermDate } from "@/app/model";
import { isZeroUnitCourse } from "@/extension/course-code";
import {
  addDiscoveredCourse,
  ingestCompanion,
  sources,
  validateReports,
  validated,
  type Report,
  type Receipt,
  type Source,
} from "./companion";
import { excludedCourse, itemKey, legacyItemKey } from "./exclusions";
import { sourceState, termScope, providerIdentity } from "./companion-contract";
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
            course: row.course,
            title: i.title,
            type: i.type,
            sourceId: row.sourceId,
            providerRecordId: i.providerRecordId,
            identityConfidence: row.identityConfidence,
            date: i.date || undefined,
            time: i.time || undefined,
            end: i.end || undefined,
            assigned: row.assigned || undefined,
            available: row.available === true || undefined,
            closingDate: row.closingDate,
            closingTime: row.closingTime,
            schedulePattern: row.schedulePattern === true || undefined,
            room: i.room || undefined,
            url: i.url || undefined,
          };
          const k = JSON.stringify([
            reviewKey(clean),
            clean.date,
            clean.time,
            clean.end,
          ]);
          if (rows.has(k)) duplicates++;
          rows.set(k, {
            ...clean,
            ...(rows.get(k)?.available ? { available: true } : {}),
            ...(rows.get(k)?.assigned && !clean.assigned
              ? { assigned: rows.get(k)?.assigned }
              : {}),
          });
        } catch {
          rejected++;
        }
      }
      const observed = rows.size;
      const seen = new Set([...rows.values()].map(reviewKey));
      for (const row of old?.items || []) {
        if (seen.has(reviewKey(row))) continue;
        if (
          data.blockedItems?.includes(reviewKey(row)) ||
          data.blockedItems?.includes(legacyItemKey(row.course, row)) ||
          excludedCourse(data, row.course)
        )
          continue;
        rows.set(
          JSON.stringify([reviewKey(row), row.date, row.time, row.end]),
          row,
        );
      }
      const courses = [
        ...new Set(
          [...(r.courses || []), ...(old?.courses || []), ...rows.values()].map(
            (c) => (typeof c === "string" ? c : c.course),
          ),
        ),
      ].filter(
        (c) =>
          !excludedCourse(data, c) &&
          candidate.courses.includes(c) &&
          !data.excluded?.includes(data.courses.indexOf(c)),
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

export function approveCompanion(
  data: Data,
  id: string,
  omitCourses: string[],
  omitItems: string[],
  selectedSources?: Source[],
  includeZero: string[] = [],
) {
  const draft = data.companionDraft;
  if (
    !draft ||
    draft.id !== id ||
    draft.term !== semesterKey(data) ||
    draft.configVersion !== data.syncConfigVersion
  )
    throw Error("The import preview changed. Review the latest scan.");
  const available = draft.reports.filter(
    (r) => r.outcome === "partial" && (r.items.length || r.courses?.length),
  );
  const selected = selectedSources ?? available.map((r) => r.source);
  if (
    !selected.length ||
    selected.some((s) => !available.some((r) => r.source === s))
  )
    throw Error("No usable sources selected.");
  const reports = available.filter((r) => selected.includes(r.source));
  const codes = reviewCourses({ ...draft, reports });
  const keys = new Set(reports.flatMap((r) => r.items.map(reviewKey)));
  if (
    !Array.isArray(omitCourses) ||
    omitCourses.some((c) => !codes.includes(c)) ||
    !Array.isArray(omitItems) ||
    omitItems.some((k) => !keys.has(k)) ||
    !Array.isArray(includeZero) ||
    includeZero.some((c) => !codes.includes(c) || !isZeroUnitCourse(c))
  )
    throw Error("Invalid review choices.");
  const excluded = new Set([
    ...omitCourses,
    ...codes.filter(
      (c) =>
        isZeroUnitCourse(c) &&
        !includeZero.includes(c) &&
        !data.courses.includes(c),
    ),
  ]);
  const skipped = new Set(omitItems);
  const seen = new Map<string, string>();
  for (const row of reports.flatMap((r) => r.items)) {
    const key = reviewKey(row),
      value = JSON.stringify([row.date, row.time, row.end]);
    if (excluded.has(row.course) || skipped.has(key)) continue;
    if (seen.has(key) && seen.get(key) !== value)
      throw Error(
        "Conflicting portal dates. Exclude the conflicting record or retry the source.",
      );
    seen.set(key, value);
  }
  const wanted = codes.filter((c) => !excluded.has(c));
  if (new Set([...data.courses, ...wanted]).size > 16)
    throw Error("Select at most 16 active courses.");
  const pending = draft.reports.filter(
    (r) => !selected.includes(r.source) && r.outcome === "partial",
  );
  const states = { ...data.companionSources };
  const now = new Date().toISOString();
  for (const r of reports) {
    const state = sourceState(data, r.source);
    states[r.source] = {
      ...state,
      approvedCourses: [
        ...new Set([
          ...state.approvedCourses,
          ...[...(r.courses || []), ...r.items.map((i) => i.course)].filter(
            (c) => wanted.includes(c),
          ),
        ]),
      ],
      lastConfirmedAt: now,
    };
  }
  const base: Data = {
    ...data,
    companionReviewed: semesterKey(data),
    companionSources: states,
    companionDraft: pending.length
      ? { ...draft, id: crypto.randomUUID(), reports: pending }
      : undefined,
    blockedCourses: [...new Set([...(data.blockedCourses || []), ...excluded])],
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
  const result = ingestCompanion(
    base,
    reports.map((r) => ({
      ...r,
      courses: [
        ...new Set([...(r.courses || []), ...r.items.map((i) => i.course)]),
      ].filter((c) => wanted.includes(c)),
      items: r.items.filter(
        (i) => wanted.includes(i.course) && !skipped.has(reviewKey(i)),
      ),
    })),
  );
  for (const receipt of result.receipts)
    result.data.companionSources![receipt.source] = {
      ...sourceState(result.data, receipt.source),
      lastReceipt: receipt,
    };
  return result;
}

// Approvals authorize only the observed source/course pairs, never a future roster.
export function applyCompanionReport(data: Data, report: Report) {
  const state = sourceState(data, report.source);
  const allowed = new Set(
    state.approvedCourses.filter(
      (c) =>
        data.courses.includes(c) &&
        !excludedCourse(data, c) &&
        !data.excluded?.includes(data.courses.indexOf(c)),
    ),
  );
  const ids = new Map<string, Set<string>>();
  const key = (i: CourseRecord) => {
    try {
      return providerIdentity(data, report.source, i);
    } catch {
      return "";
    }
  };
  for (const i of report.items) {
    const id = key(i);
    if (!id) continue;
    const dates = ids.get(id) || new Set<string>();
    dates.add(JSON.stringify([i.date || "", i.time || "", i.end || ""]));
    ids.set(id, dates);
  }
  const ambiguous = (i: CourseRecord) => (ids.get(key(i))?.size || 0) > 1;
  const known = {
    ...report,
    courses: (report.courses || []).filter((c) => allowed.has(c)),
    items: report.items.filter((i) => allowed.has(i.course) && !ambiguous(i)),
  };
  const unknown = {
    ...report,
    courses: (report.courses || []).filter((c) => !allowed.has(c)),
    items: report.items.filter((i) => !allowed.has(i.course) || ambiguous(i)),
  };
  const observed = new Set(known.items.map(key));
  const oldDraft = data.companionDraft;
  const cleaned = oldDraft
    ? {
        ...data,
        companionDraft: {
          ...oldDraft,
          id: observed.size ? crypto.randomUUID() : oldDraft.id,
          reports: oldDraft.reports.map((r) =>
            r.source === report.source
              ? {
                  ...r,
                  items: r.items.filter((i) => !observed.has(reviewKey(i))),
                }
              : r,
          ),
        },
      }
    : data;
  const applied = ingestCompanion(cleaned, [known]);
  const staged = stageCompanion(applied.data, [unknown]);
  const a = applied.receipts[0],
    b = staged.receipts[0];
  // Successful checks on previously approved courses advance confirmation.
  if (
    report.outcome === "partial" &&
    (known.courses.length || known.items.length)
  )
    staged.data.companionSources![report.source] = {
      ...sourceState(staged.data, report.source),
      lastConfirmedAt: a.at,
    };
  const receipt: Receipt = {
    ...a,
    received: report.items.length,
    skipped: a.skipped + b.skipped,
    rejected: (a.rejected || 0) + (b.rejected || 0),
    excluded: (a.excluded || 0) + (b.excluded || 0),
    duplicates: (a.duplicates || 0) + (b.duplicates || 0),
    pending: b.pending || unknown.courses.length ? b.pending : undefined,
    conflicts: report.items.filter(ambiguous).length,
    coverage: report.coverage,
  };
  staged.data.companionSources![report.source] = {
    ...sourceState(staged.data, report.source),
    lastReceipt: receipt,
  };
  return { data: staged.data, receipt };
}
