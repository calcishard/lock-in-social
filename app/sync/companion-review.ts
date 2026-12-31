import { observationKey } from "@/extension/record-contract";
import type { Data } from "@/app/model";
import { isZeroUnitCourse } from "@/extension/course-code";
import {
  ingestCompanion,
  validated,
  type Report,
  type Receipt,
  type Source,
} from "./companion";
import {
  courseKey,
  excludedCourse,
  itemKey,
  legacyItemKey,
} from "./exclusions";
import { sourceState } from "./companion-contract";
import type { CourseRecord } from "./imports";

import {
  stageCompanion,
  reviewKey,
  reviewCourses,
  semesterKey,
} from "./companion-stage";
export * from "./companion-stage";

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
      value = observationKey(row);
    if (excluded.has(row.course) || skipped.has(key)) continue;
    if (seen.has(key) && seen.get(key) !== value)
      throw Error(
        "Conflicting portal dates or titles. Exclude the conflicting record or retry the source.",
      );
    seen.set(key, value);
  }
  const wanted = codes.filter((c) => !excluded.has(c));
  const wantedKeys = new Set(wanted.map(courseKey));
  const omittedKeys = new Set([...excluded].map(courseKey));
  if (
    wanted.some((c) =>
      data.archivedCourses?.some(
        (i) => courseKey(data.courses[i]) === courseKey(c),
      ),
    )
  )
    throw Error("Archived courses cannot be restored through synchronization.");
  if (new Set([...data.courses, ...wanted]).size > 16)
    throw Error("Select at most 16 active courses.");
  const pending = draft.reports.filter(
    (r) => !selected.includes(r.source) && r.outcome === "partial",
  );
  const states = { ...data.companionSources };
  // A global exclusion must also revoke earlier per-source approvals.
  for (const source of Object.keys(states) as Source[])
    states[source] = {
      ...states[source]!,
      approvedCourses: states[source]!.approvedCourses.filter(
        (c) => !omittedKeys.has(courseKey(c)),
      ),
    };
  const now = new Date().toISOString();
  for (const r of reports) {
    const state = states[r.source] || sourceState(data, r.source);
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
    blockedCourses: [
      ...new Set([
        ...(data.blockedCourses || []).filter(
          (c) => !wantedKeys.has(courseKey(c)),
        ),
        ...excluded,
      ]),
    ],
    blockedItems: [...new Set([...(data.blockedItems || []), ...omitItems])],
    excluded: [
      ...new Set([
        ...(data.excluded || []).filter(
          (i) => !wantedKeys.has(courseKey(data.courses[i])),
        ),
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
  if (
    wanted.some(
      (c) =>
        !result.data.courses.includes(c) ||
        excludedCourse(result.data, c) ||
        result.data.excluded?.includes(result.data.courses.indexOf(c)),
    )
  )
    throw Error(
      "Course configuration changed. Review the course selection and retry.",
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
  // Pre-upgrade queues may still contain open-tab observations. They are
  // diagnostics, not fresh evidence that a confirmed deadline was withdrawn.
  if (
    report.coverage?.reasons.some((reason) =>
      /open page not freshness verified|course navigation disabled/i.test(
        reason,
      ),
    )
  )
    report = { ...report, outcome: "unavailable", items: [], courses: [] };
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
  const keys = new Map<CourseRecord, string>();
  for (const row of report.items) {
    if (!allowed.has(row?.course)) continue;
    try {
      const item = validated(row, report.source, data);
      if (
        data.blockedItems?.includes(itemKey(row.course, item)) ||
        data.blockedItems?.includes(legacyItemKey(row.course, item)) ||
        (item.external && data.skipIds?.includes(item.external))
      )
        continue;
      const id = item.providerRecordId!;
      keys.set(row, id);
      const observations = ids.get(id) || new Set<string>();
      observations.add(observationKey(item));
      ids.set(id, observations);
    } catch {
      // Invalid observations are counted by ingestion but never retract a
      // previously staged valid correction or create a false ambiguity.
    }
  }
  const key = (row: CourseRecord) => keys.get(row) || "";
  const ambiguous = (row: CourseRecord) => (ids.get(key(row))?.size || 0) > 1;
  const known = {
    ...report,
    courses: (report.courses || []).filter((c) => allowed.has(c)),
    items: report.items.filter((i) => allowed.has(i?.course) && !ambiguous(i)),
  };
  const unknown = {
    ...report,
    courses: (report.courses || []).filter((c) => !allowed.has(c)),
    items: report.items.filter((i) => !allowed.has(i?.course) || ambiguous(i)),
  };
  const observed = new Set(known.items.map(key).filter(Boolean));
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
    conflicts: (a.conflicts || 0) + (b.conflicts || 0),
    coverage: report.coverage,
  };
  staged.data.companionSources![report.source] = {
    ...sourceState(staged.data, report.source),
    lastReceipt: receipt,
  };
  return { data: staged.data, receipt };
}
