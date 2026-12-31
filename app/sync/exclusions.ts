import type { Data, Item } from "@/app/model";

export const courseKey = (code: string) =>
  code.toUpperCase().replace(/\s+/g, "");
// Class occurrences are independent; coursework identity survives deadline changes.
export function itemKey(
  code: string,
  item: Pick<Item, "type" | "title"> &
    Partial<Pick<Item, "date" | "time" | "providerRecordId">>,
) {
  return item.providerRecordId || legacyItemKey(code, item);
}
export function legacyItemKey(
  code: string,
  item: Pick<Item, "type" | "title"> & Partial<Pick<Item, "date" | "time">>,
) {
  return JSON.stringify([
    courseKey(code),
    item.type,
    item.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""),
    ...(item.type === "Class" ? [item.date, item.time] : []),
  ]);
}
export function excludedCourse(data: Data, code: string) {
  return (data.blockedCourses || []).some(
    (c) => courseKey(c) === courseKey(code),
  );
}
export function removeItems(data: Data, ids: string[]): Data {
  const removed = new Set(ids);
  const items = data.items.filter((i) => removed.has(i.id));
  return {
    ...data,
    items: data.items.filter((i) => !removed.has(i.id)),
    conflicts: data.conflicts?.filter((c) => !removed.has(c.oldId)),
    skipIds: [
      ...new Set([
        ...(data.skipIds || []),
        ...items.flatMap((i) =>
          i.external && !i.providerRecordId ? [i.external] : [],
        ),
      ]),
    ],
    blockedItems: [
      ...new Set([
        ...(data.blockedItems || []),
        ...items
          .filter((i) => i.imported || i.external)
          .flatMap((i) => [
            itemKey(data.courses[i.c], i),
            ...(i.providerAliases || []).filter((a) => a.startsWith("[")),
          ]),
      ]),
    ],
  };
}
