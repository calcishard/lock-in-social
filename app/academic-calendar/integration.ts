import { add, days, todayISO } from "@/app/dates";
import type { Data, Item } from "@/app/model";
import { excludedCourse, itemKey, legacyItemKey } from "@/app/sync/exclusions";
import type { CalendarSnapshot } from "./model";

export type AppliedCalendar = {
  term: string;
  revision: number;
  dates: string[];
};
export type HeldClass = { term: string; item: Item };

export function effectiveNonTeachingDates(data: Data) {
  return [
    ...new Set([
      ...(data.nonTeachingDates || []),
      ...(data.useAcademicCalendar &&
      data.academicCalendar?.term === data.portalTerm
        ? data.academicCalendar!.dates
        : []),
    ]),
  ]
    .filter((d) => d >= data.start && d <= data.finish)
    .sort();
}

export function reconcileAcademicCalendar(
  data: Data,
  snapshot: CalendarSnapshot | undefined,
  today = todayISO("America/Toronto"),
): Data {
  const term = data.portalTerm;
  const verified = snapshot?.terms.find((t) => t.key === term);
  // A failed fetch still exposes the last verified snapshot, not empty dates.
  const applied =
    data.useAcademicCalendar && verified && snapshot
      ? {
          term: verified.key,
          revision: snapshot.revision,
          dates: [
            ...new Set(
              verified.exceptions.flatMap((r) =>
                Array.from({ length: days(r.start, r.end) + 1 }, (_, i) =>
                  add(r.start, i),
                ),
              ),
            ),
          ].sort(),
        }
      : data.useAcademicCalendar && data.academicCalendar?.term === term
        ? data.academicCalendar
        : undefined;
  const official = new Set(applied?.dates || []);
  const held = [...(data.academicCalendarHeld || [])];
  const items = [...data.items];
  const ids = new Set(items.map((i) => i.id));
  const providers = new Set(
    items.map((i) => i.providerRecordId).filter(Boolean),
  );
  const occurrences = new Set(
    items
      .filter((i) => i.type === "Class")
      .map((i) => legacyItemKey(data.courses[i.c], i)),
  );
  const manualBreaks = new Set(data.nonTeachingDates || []);
  let changed =
    JSON.stringify(applied) !== JSON.stringify(data.academicCalendar);
  const remaining = held.filter(({ term: scoped, item }) => {
    if (
      scoped !== term ||
      item.date < today ||
      item.date < data.start ||
      item.date > data.finish ||
      official.has(item.date) ||
      manualBreaks.has(item.date)
    )
      return true;
    changed = true;
    if (
      data.archivedCourses?.includes(item.c) ||
      data.excluded?.includes(item.c) ||
      excludedCourse(data, data.courses[item.c]) ||
      data.blockedItems?.includes(itemKey(data.courses[item.c], item)) ||
      data.blockedItems?.includes(legacyItemKey(data.courses[item.c], item)) ||
      (item.external && data.skipIds?.includes(item.external)) ||
      ids.has(item.id) ||
      occurrences.has(legacyItemKey(data.courses[item.c], item)) ||
      (item.providerRecordId && providers.has(item.providerRecordId))
    )
      return false;
    items.push(item);
    ids.add(item.id);
    occurrences.add(legacyItemKey(data.courses[item.c], item));
    if (item.providerRecordId) providers.add(item.providerRecordId);
    return false;
  });
  const removed = new Set<string>();
  // Retain exact identities in protected storage. Never remove manual/one-off
  // meetings, history, notes or records with an unresolved portal correction.
  const keep = items.filter((item) => {
    if (
      !term ||
      !official.has(item.date) ||
      item.date <= today ||
      item.type !== "Class" ||
      item.source !== "Mosaic" ||
      !item.schedulePattern ||
      item.calendarException ||
      item.status !== "Scheduled" ||
      item.notes ||
      item.checkedAt ||
      item.done ||
      item.history ||
      data.conflicts?.some((q) => q.oldId === item.id)
    )
      return true;
    remaining.push({ term, item });
    removed.add(item.id);
    changed = true;
    return false;
  });
  if (!changed) return data;
  return {
    ...data,
    academicCalendar: applied,
    academicCalendarHeld: remaining.length ? remaining : undefined,
    items: keep,
    conflicts: data.conflicts?.filter((q) => !removed.has(q.oldId)),
  };
}
