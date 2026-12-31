import type { Data, Item, Study } from "@/app/model";

// The transport is a small delta; the database still commits a whole snapshot
// atomically. Protected server fields never appear in client changes.
const settings = [
  "times",
  "courses",
  "autoCourses",
  "names",
  "school",
  "term",
  "portalTerm",
  "nonTeachingDates",
  "useAcademicCalendar",
  "zone",
  "goal",
  "start",
  "finish",
  "practice",
  "attempts",
  "sync",
  "budget",
  "excluded",
  "archivedCourses",
  "trail",
  "conflicts",
  "customTimes",
  "skipIds",
  "blockedCourses",
  "blockedItems",
  "daily",
] as const;
type Setting = (typeof settings)[number];
type MapDelta<T> = { put: Record<string, T>; remove: string[] };
export type PlannerDelta = {
  settings: Partial<Pick<Data, Setting>>;
  unset: Setting[];
  items: { put: Item[]; remove: string[] };
  logs: MapDelta<Study>;
  links: MapDelta<string>;
};
const same = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);
function recordDelta<T>(
  before: Record<string, T>,
  after: Record<string, T>,
): MapDelta<T> {
  return {
    put: Object.fromEntries(
      Object.entries(after).filter(([k, value]) => !same(before[k], value)),
    ),
    remove: Object.keys(before).filter((k) => !Object.hasOwn(after, k)),
  };
}
export function createDelta(before: Data, after: Data): PlannerDelta {
  const old = new Map(before.items.map((i) => [i.id, i]));
  const ids = new Set(after.items.map((i) => i.id));
  return {
    settings: Object.fromEntries(
      settings
        .filter((k) => after[k] !== undefined && !same(before[k], after[k]))
        .map((k) => [k, after[k]]),
    ),
    unset: settings.filter(
      (k) => before[k] !== undefined && after[k] === undefined,
    ),
    items: {
      put: after.items.filter((i) => !same(old.get(i.id), i)),
      remove: before.items.filter((i) => !ids.has(i.id)).map((i) => i.id),
    },
    logs: recordDelta(before.logs, after.logs),
    links: recordDelta(before.links, after.links),
  };
}
const safe = (k: unknown): k is string =>
  typeof k === "string" &&
  k.length <= 500 &&
  !["__proto__", "prototype", "constructor"].includes(k);
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
function mapPatch<T>(before: Record<string, T>, delta: MapDelta<T>) {
  if (
    !record(delta?.put) ||
    !Array.isArray(delta.remove) ||
    !Object.keys(delta.put).every(safe) ||
    !delta.remove.every(safe)
  )
    throw Error("Invalid map delta");
  const next = { ...before };
  for (const key of delta.remove) delete next[key];
  return { ...next, ...delta.put };
}
export function applyDelta(before: Data, patch: PlannerDelta): Data | null {
  try {
    if (
      !record(patch?.settings) ||
      !Array.isArray(patch.unset) ||
      !Object.keys(patch.settings).every((k) =>
        settings.includes(k as Setting),
      ) ||
      !patch.unset.every((k) => settings.includes(k)) ||
      !Array.isArray(patch.items?.put) ||
      !Array.isArray(patch.items.remove) ||
      !patch.items.put.every((i) => i && safe(i.id)) ||
      !patch.items.remove.every(safe) ||
      new Set(patch.items.put.map((i) => i.id)).size !== patch.items.put.length
    )
      return null;
    const data = { ...before, ...patch.settings };
    for (const key of patch.unset) Reflect.deleteProperty(data, key);
    const items = new Map(before.items.map((i) => [i.id, i]));
    for (const id of patch.items.remove) items.delete(id);
    for (const item of patch.items.put) items.set(item.id, item);
    data.items = [...items.values()];
    data.logs = mapPatch(before.logs, patch.logs);
    data.links = mapPatch(before.links, patch.links);
    return data;
  } catch {
    return null;
  }
}
