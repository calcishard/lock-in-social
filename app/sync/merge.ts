import { excludedCourse, itemKey, legacyItemKey } from "@/app/sync/exclusions";
import { isWork, type Data, type Item } from "@/app/model";

export const clean = (s: string) =>
  s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
export const changeKey = (i: Item) =>
  JSON.stringify([
    i.providerRecordId || i.external,
    i.date,
    i.time,
    i.end,
    ...(i.calendarOccurrence ? [i.title, i.room] : []),
  ]);
export function releaseFields(old: Item, incoming: Item): Partial<Item> {
  const confirmed = incoming.releaseOrigin === "portal" || !!incoming.sourceKey;
  return {
    ...(old.releaseOrigin !== "manual" && confirmed
      ? {
          assigned: incoming.assigned,
          releaseOrigin: "portal",
          sourceKey: incoming.sourceKey,
        }
      : {}),
    ...(incoming.firstSeen
      ? { firstSeen: old.firstSeen || incoming.firstSeen }
      : {}),
    ...(incoming.availableSince
      ? {
          availableSince: [old.availableSince, incoming.availableSince]
            .filter(Boolean)
            .sort()[0],
        }
      : {}),
    ...(incoming.closingDate
      ? { closingDate: incoming.closingDate, closingTime: incoming.closingTime }
      : {}),
  };
}
export function merge(
  data: Data,
  input: Item[],
  force = false,
  catalog = data.courses,
) {
  const items = [...data.items];
  // Match only within one course and kind. Indices preserve first-match
  // precedence, including records added earlier in this same import.
  const buckets = new Map<string, number[]>();
  function bucket(item: Item) {
    const key = item.c + ":" + item.type;
    let entries = buckets.get(key);
    if (!entries) {
      entries = [];
      buckets.set(key, entries);
    }
    return entries;
  }
  items.forEach((item, index) => bucket(item).push(index));
  const titles = items.map((item) => clean(item.title));
  const skipped = new Set(data.skipIds);
  const blocked = new Set(data.blockedItems);
  const conflicts = [...(data.conflicts || [])];
  let held = 0;
  let conflictsChanged = false;
  let added = 0,
    updated = 0;
  for (const i of input) {
    if (
      i.c < 0 ||
      !catalog[i.c] ||
      !i.title ||
      !i.type ||
      (isWork(i.type) && !i.date)
    )
      continue;
    if (
      !force &&
      (excludedCourse(data, catalog[i.c]) ||
        (i.external && skipped.has(i.external)) ||
        blocked.has(itemKey(catalog[i.c], i)) ||
        blocked.has(legacyItemKey(catalog[i.c], i)))
    )
      continue;
    const title = clean(i.title);
    const candidates = bucket(i);
    const calendarLegacy = i.calendarOccurrence
      ? candidates.filter((position) => {
          const old = items[position];
          return (
            !old.calendarOccurrence &&
            old.source === i.source &&
            old.group === i.group &&
            (old.external ===
              i.source + "|" + i.group + i.calendarOccurrence!.slice(0, 10) ||
              old.external === i.source + "|" + i.group) &&
            old.time === i.time
          );
        })
      : [];
    const index =
      (i.calendarOccurrence
        ? candidates.find((position) => items[position].external === i.external)
        : undefined) ??
      (calendarLegacy && calendarLegacy.length === 1
        ? calendarLegacy[0]
        : undefined) ??
      candidates.find((position) => {
        const old = items[position];
        if (i.calendarOccurrence) return false;
        if (i.providerRecordId)
          return (
            old.providerRecordId === i.providerRecordId ||
            (!old.providerRecordId && old.imported === true && old.id === i.id)
          );
        if (old.providerRecordId && old.external !== i.external) return false;
        if (i.external) {
          if (
            old.external === i.external ||
            i.external === i.source + "|" + old.external
          )
            return true;
          if (old.external && old.source === i.source) return false;
        }
        const sameTitle = title
          ? titles[position] === title
          : old.title === i.title;
        return i.type === "Class"
          ? old.date === i.date && (old.time === i.time || sameTitle)
          : sameTitle;
      }) ??
      -1;
    if (index < 0) {
      if (!force && i.external && skipped.has(i.external)) continue;
      candidates.push(items.length);
      titles.push(title);
      items.push({ ...i, imported: true });
      added++;
      continue;
    }
    const old = items[index];
    const changed =
      (i.date && old.date && i.date !== old.date) ||
      ((i.time || i.external === old.external) && i.time !== old.time) ||
      (i.end && i.end !== old.end) ||
      (!!i.calendarOccurrence &&
        (i.room !== old.room || i.title !== old.title));
    const prev = conflicts.findIndex(
      (q) =>
        q.oldId === old.id &&
        ((q.incoming.providerRecordId || q.incoming.external) ===
          (i.providerRecordId || i.external) ||
          (!q.incoming.providerRecordId && q.incoming.external === i.external)),
    );
    const removeConflict = () => {
      if (prev >= 0) {
        conflicts.splice(prev, 1);
        conflictsChanged = true;
      }
    };
    const identity =
      i.calendarOccurrence && !old.calendarOccurrence
        ? {
            calendarOccurrence: i.calendarOccurrence,
            external: i.external,
            group: i.group,
          }
        : i.providerRecordId && !old.providerRecordId
          ? {
              providerRecordId: i.providerRecordId,
              providerConfidence: i.providerConfidence,
              providerAliases: [
                ...new Set([
                  ...(old.providerAliases || []),
                  ...(old.external ? [old.external] : []),
                ]),
              ],
            }
          : {};
    if (old.status === "Attended" || old.status === "Completed") {
      if (identity.providerRecordId || identity.calendarOccurrence) {
        items[index] = { ...old, ...identity };
        updated++;
      }
      removeConflict();
      continue;
    }
    if (changed && i.date) {
      const next = {
        ...old,
        ...identity,
        ...(i.availableSince
          ? {
              availableSince: [old.availableSince, i.availableSince]
                .filter(Boolean)
                .sort()[0],
            }
          : {}),
        ...(i.firstSeen ? { firstSeen: old.firstSeen || i.firstSeen } : {}),
      };
      if (
        (Object.keys(next) as (keyof Item)[]).some((k) => next[k] !== old[k])
      ) {
        items[index] = next;
        updated++;
      }
      if (
        old.ignoredChange === changeKey(i) ||
        old.ignoredChange === changeKey({ ...i, providerRecordId: undefined })
      ) {
        removeConflict();
        continue;
      }
      if (prev >= 0) {
        const prior = conflicts[prev].incoming;
        if (
          changeKey(prior) === changeKey(i) &&
          prior.room === i.room &&
          prior.url === i.url &&
          prior.sourceKey === i.sourceKey &&
          prior.closingDate === i.closingDate &&
          prior.closingTime === i.closingTime &&
          (!i.sourceKey || prior.assigned === i.assigned)
        )
          continue;
      }
      const conflict = { oldId: old.id, incoming: i };
      if (prev >= 0) conflicts[prev] = conflict;
      else if (conflicts.length < 150) conflicts.push(conflict);
      else
        throw Error("Resolve outstanding date changes before importing more.");
      conflictsChanged = true;
      held++;
      continue;
    }
    removeConflict();
    const sameChild =
      i.source === "ChildsMath" && i.external && old.external === i.external;
    const next = {
      ...old,
      ...identity,
      ...(i.providerAliases &&
      i.providerAliases.some((a) => !old.providerAliases?.includes(a))
        ? {
            providerAliases: [
              ...new Set([
                ...(old.providerAliases || []),
                ...i.providerAliases,
              ]),
            ],
          }
        : {}),
      ...(sameChild || i.providerRecordId || i.calendarOccurrence
        ? { title: i.title }
        : {}),
      ...(i.source === "ChildsMath" && !old.source ? { source: i.source } : {}),
      date: i.date || old.date,
      time:
        i.time ||
        (i.source === "ChildsMath" && i.date && i.date !== old.date
          ? ""
          : old.time),
      end: i.end || old.end,
      room: i.room || old.room,
      url: i.providerRecordId ? old.url || i.url : i.url || old.url,
      weight: i.weight || old.weight,
      notes: old.notes || i.notes,
      external: i.providerRecordId
        ? old.external || i.external
        : i.external || old.external,
      ...releaseFields(old, i),
      ...(i.calendarOccurrence
        ? { calendarOccurrence: i.calendarOccurrence, group: i.group }
        : {}),
      ...(i.schedulePattern ? { schedulePattern: true } : {}),
    };
    if ((Object.keys(next) as (keyof Item)[]).some((k) => next[k] !== old[k])) {
      titles[index] = clean(next.title);
      items[index] = next;
      updated++;
    }
  }
  return {
    data: { ...data, items, conflicts },
    changed: !!(added || updated || conflictsChanged),
    added,
    updated,
    held,
  };
}
