import { effectiveNonTeachingDates } from "@/app/academic-calendar/integration";
import type { Data } from "@/app/model";
import type { Report, Receipt, Source, Outcome } from "./companion";
import type { CourseRecord } from "./imports";
import { courseKey } from "./exclusions";

export { COMPANION_PROTOCOL as protocol } from "@/extension/release-contract";
export const replayLedgerVersion = 1;
export type Coverage = {
  complete: boolean;
  reasons: string[];
  rows: number;
  courses: number;
  eligiblePages?: number;
  attemptedPages?: number;
  remainingPages?: number;
  readablePages?: number;
};
export type Scope = { semesterId: string; syncConfigVersion: number };
export type Attempt = { outcome: Outcome; at: string; coverage?: Coverage };
export type SourceState = {
  approvedCourses: string[];
  currentAttempt?: Attempt;
  lastUsable?: Attempt;
  lastConfirmedAt?: string;
  lastReceipt?: Receipt;
  // Term-scoped ordered tombstones, with recent final receipts for exact retries.
  // Never evict an ID while its semester/config can still accept reports.
  issuedGeneration?: number;
  completedGeneration?: number;
  scanReservations?: {
    id: string;
    device: string;
    version: number;
    generation: number;
  }[];
  scanHistory?: {
    ids: string[];
    recent: { id: string; device: string; digest: string; receipt: Receipt }[];
  };
  scan?: {
    id: string;
    device: string;
    version: number;
    generation?: number;
    next: number;
    acks: { digest: string; receipt: Receipt }[];
    report?: Report;
  };
};
export type SourceStates = Partial<Record<Source, SourceState>>;
export const sourceState = (data: Data, source: Source): SourceState =>
  data.companionSources?.[source] ?? { approvedCourses: [] };

export function defaultPortalTerm(start: string) {
  const month = Number(start.slice(5, 7));
  return start
    ? start.slice(0, 4) +
        " " +
        (month <= 4 ? "Winter" : month <= 8 ? "Spring/Summer" : "Fall")
    : "";
}
export function portalStart(data: Data) {
  const term = data.portalTerm || defaultPortalTerm(data.start);
  const year = term.match(/20\d\d/)?.[0];
  return year
    ? year +
        (/winter/i.test(term)
          ? "-01-01"
          : /fall/i.test(term)
            ? "-09-01"
            : "-05-01")
    : data.start;
}
export const termScope = (data: Data) =>
  data.semesterId || data.start + "/" + data.finish;
export const stableCourseId = (data: Data, code: string) =>
  data.courseIds?.[data.courses.indexOf(code)] ||
  termScope(data) + ":" + courseKey(code);

// Preserve historical indices (items, logs, links, attempts) rather than
// guessing how to combine two histories. Prefer an active canonical course;
// archive other duplicate codes in place.
export function repairCourseIdentities(data: Data) {
  const archived = new Set(data.archivedCourses || []);
  const excluded = new Set(data.excluded || []);
  const survivors = new Map<string, number>();
  const occupied = new Set(data.courses.map(courseKey));
  const ids = data.courses.map(
    (c, i) => data.courseIds?.[i] || stableCourseId(data, c),
  );
  const duplicateIds = new Set(ids.filter((id, i) => ids.indexOf(id) !== i));
  const groups = new Map<string, number>();
  data.courses.forEach((code, i) => {
    const key = courseKey(code);
    groups.set(key, (groups.get(key) || 0) + 1);
    const survivor = survivors.get(key);
    if (survivor === undefined || (archived.has(survivor) && !archived.has(i)))
      survivors.set(key, i);
  });
  const ambiguous = ids.filter(
    (id, i) =>
      duplicateIds.has(id) || (groups.get(courseKey(data.courses[i])) || 0) > 1,
  );
  if (!ambiguous.length) return { data, ambiguous: [] as string[] };
  const usedIds = new Set<string>();
  const obsoleteArchiveBlocks = new Set<string>();
  const courses = data.courses.map((code, i) => {
    const key = courseKey(code);
    let label = code;
    const survivor = survivors.get(key)!;
    if (survivor !== i) {
      // Move the archived label's sync block to its historical replacement,
      // unless the canonical survivor is itself archived or excluded.
      if (archived.has(i) && !archived.has(survivor) && !excluded.has(survivor))
        obsoleteArchiveBlocks.add(code);
      let n = 2;
      do {
        const suffix = " [legacy " + n++ + "]";
        label = code.slice(0, 40 - suffix.length).trimEnd() + suffix;
      } while (occupied.has(courseKey(label)));
      occupied.add(courseKey(label));
      archived.add(i);
    }
    if (label !== code || usedIds.has(ids[i])) ids[i] = crypto.randomUUID();
    usedIds.add(ids[i]);
    return label;
  });
  return {
    ambiguous: [...new Set(ambiguous)],
    data: {
      ...data,
      courses,
      courseIds: ids,
      archivedCourses: [...archived],
      excluded: [...new Set([...(data.excluded || []), ...archived])],
      blockedCourses: [
        ...new Set([
          ...(data.blockedCourses || []).filter(
            (code) => !obsoleteArchiveBlocks.has(code),
          ),
          ...[...archived].map((i) => courses[i]),
        ]),
      ],
      syncConfigVersion: (data.syncConfigVersion || 1) + 1,
    },
  };
}

export function initializeContract(data: Data): Data & Scope {
  if (data.semesterId && data.syncConfigVersion) {
    if (data.companionReplayVersion === replayLedgerVersion)
      return data as Data & Scope;
    // Pre-ledger snapshots cannot identify scans already superseded before
    // deployment. Fence their old uploads once, without resetting the term.
    const syncConfigVersion = data.syncConfigVersion + 1;
    const draft = data.companionDraft;
    return {
      ...data,
      semesterId: data.semesterId,
      syncConfigVersion,
      companionReplayVersion: replayLedgerVersion,
      companionDraft:
        draft?.term === data.semesterId &&
        draft.configVersion === data.syncConfigVersion
          ? {
              ...draft,
              id: crypto.randomUUID(),
              configVersion: syncConfigVersion,
            }
          : draft,
    };
  }
  const next: Data & Scope = {
    ...data,
    semesterId: crypto.randomUUID(),
    syncConfigVersion: 1,
    companionReplayVersion: replayLedgerVersion,
    portalTerm: data.portalTerm || defaultPortalTerm(data.start),
    companionSources: {},
  };
  next.courseIds = data.courses.map(
    (c, i) => data.courseIds?.[i] || stableCourseId(next, c),
  );
  // A legacy blanket approval is not permission to discover future courses.
  // Only actual imported source/course pairs are evidence of prior approval.
  for (const item of data.items) {
    if (!item.external?.includes("|companion-")) continue;
    const source = item.external.split("|")[0] as Source;
    if (!["Avenue", "Mosaic", "ChildsMath"].includes(source)) continue;
    const state = sourceState(next, source);
    next.companionSources![source] = {
      ...state,
      approvedCourses: [
        ...new Set([...state.approvedCourses, data.courses[item.c]]),
      ],
    };
  }
  if (data.companionDraft) {
    const reports = data.companionDraft.reports.filter(
      (r) => r.outcome === "partial",
    );
    next.companionDraft = reports.length
      ? {
          ...data.companionDraft,
          id: crypto.randomUUID(),
          term: next.semesterId,
          configVersion: 1,
          reports: reports.map((r) => ({
            ...r,
            items: r.items.map((row) => ({
              ...row,
              providerRecordId: providerIdentity(next, r.source, row),
            })),
          })),
        }
      : undefined;
    for (const r of data.companionDraft.reports) {
      const state = sourceState(next, r.source);
      const attempt = { outcome: r.outcome, at: "" };
      next.companionSources![r.source] = {
        ...state,
        currentAttempt: attempt,
        ...(r.outcome === "partial" ? { lastUsable: attempt } : {}),
      };
    }
  }
  return next;
}
export function assertScope(data: Data, value: Partial<Scope>) {
  if (!data.semesterId || value.semesterId !== data.semesterId)
    throw Error("semester changed");
  if (value.syncConfigVersion !== data.syncConfigVersion)
    throw Error("sync configuration changed");
}
export function configSignature(data: Data) {
  return JSON.stringify([
    data.start,
    data.finish,
    data.portalTerm,
    effectiveNonTeachingDates(data),
    data.zone,
    data.autoCourses,
    data.courses,
    data.courseIds,
    data.excluded,
    data.blockedCourses,
    data.blockedItems,
    data.skipIds,
    Object.entries(data.companionSources || {})
      .sort()
      .map(([s, v]) => [s, [...v.approvedCourses].sort()])
      .filter(([, v]) => v.length),
  ]);
}
export function providerIdentity(
  data: Data,
  source: Source,
  row: CourseRecord,
) {
  let portal =
    row.identityConfidence === "text"
      ? "title:" + row.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")
      : row.sourceId || "";
  if (row.url && ["Material", "Syllabus"].includes(row.type)) {
    const url = new URL(row.url);
    const topic =
      source === "Avenue" &&
      url.pathname.match(/\/content\/(\d+)\/viewContent\/(\d+)/i);
    portal = topic ? "topic:" + topic[1] + ":" + topic[2] : url.href;
  } else if (source === "ChildsMath") {
    const numbered = row.title.match(
      /^(assignment|test|quiz|midterm|final(?: exam)?|(?:matlab )?lab)\s*#?\s*(\d+)\b/i,
    );
    if (numbered)
      portal =
        numbered[1].toLowerCase().replace(/\s+/g, "") + ":" + numbered[2];
  } else if (row.url && source === "Avenue") {
    const url = new URL(row.url);
    const id = url.searchParams.get("assign") || url.searchParams.get("id");
    if (id) portal = url.pathname + ":" + id;
  }
  return JSON.stringify([
    source,
    termScope(data),
    stableCourseId(data, row.course),
    row.type,
    portal,
    ...(row.type === "Class" ? [row.date] : []),
  ]);
}

export function identityConfidence(
  source: Source,
  row: CourseRecord,
): "portal" | "text" {
  if (row.url && ["Material", "Syllabus"].includes(row.type)) return "portal";
  if (
    source === "ChildsMath" &&
    /^(assignment|test|quiz|midterm|final(?: exam)?|(?:matlab )?lab)\s*#?\s*\d+\b/i.test(
      row.title,
    )
  )
    return "portal";
  if (source === "Avenue" && row.url) {
    const u = new URL(row.url);
    if (u.searchParams.has("assign") || u.searchParams.has("id"))
      return "portal";
  }
  return "text";
}
