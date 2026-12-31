import { observationKey, observedMetadata } from "@/extension/record-contract";
import { stageCompanion } from "./companion-stage";
import { type Data, type Item, validTermDate } from "@/app/model";
import { excludedCourse, itemKey, legacyItemKey } from "./exclusions";
import { merge } from "./merge";
import { recordImport } from "./sync-history";
import {
  addDiscoveredCourse,
  validateReports,
  validated,
  type Report,
  type Receipt,
} from "./companion-records";
import type { CourseRecord } from "./imports";

export * from "./companion-records";

export function ingestCompanion(data: Data, reports: Report[]) {
  validateReports(reports, 10000);
  const receipts: Receipt[] = [];
  let next = data,
    changed = false;
  for (const report of reports) {
    const beforeCount = next.courses.length;
    for (const code of report.courses || [])
      next = addDiscoveredCourse(next, code);
    const rows = new Map<
      string,
      Map<string, { item: Item; raw: CourseRecord }>
    >();
    let rejected = 0,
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
          excluded++;
          continue;
        }
        next = candidate;
        const id = item.providerRecordId!;
        const observations =
          rows.get(id) || new Map<string, { item: Item; raw: CourseRecord }>();
        const signature = observationKey(item);
        const old = observations.get(signature);
        if (old) duplicates++;
        const metadata = observedMetadata(old?.raw, {
          ...raw,
          availableSince: item.availableSince,
          closingDate: item.closingDate,
          closingTime: item.closingTime,
        });
        const merged = {
          ...item,
          ...(metadata.availableSince
            ? { availableSince: metadata.availableSince }
            : {}),
          ...(metadata.assigned
            ? {
                assigned: metadata.assigned,
                sourceKey: metadata.assigned,
                releaseOrigin: "portal" as const,
              }
            : {}),
          ...(metadata.closingDate
            ? {
                closingDate: metadata.closingDate,
                closingTime: metadata.closingTime,
              }
            : {}),
        };
        observations.set(signature, {
          item: merged,
          raw: { ...raw, ...metadata },
        });
        rows.set(id, observations);
      } catch {
        rejected++;
      }
    }
    const coursesAdded = next.courses.length - beforeCount;
    if (coursesAdded) changed = true;
    const groups = [...rows.values()];
    const items = groups
      .filter((g) => g.size === 1)
      .flatMap((g) => [...g.values()].map((x) => x.item));
    const ambiguous = groups
      .filter((g) => g.size > 1)
      .flatMap((g) => [...g.values()].map((x) => x.raw));
    if (ambiguous.length) {
      const staged = stageCompanion(next, [
        { ...report, courses: [], items: ambiguous },
      ]);
      next = staged.data;
      changed = true;
    }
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
      skipped: rejected + excluded + duplicates,
      excluded,
      rejected,
      duplicates,
      unchanged: Math.max(0, items.length - added - updated - held),
      conflicts: ambiguous.length,
      ...(ambiguous.length ? { pending: ambiguous.length } : {}),
      coverage: report.coverage,
      at: new Date().toISOString(),
    });
  }
  return { data: next, changed, receipts };
}
