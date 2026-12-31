import type { Data, Item } from "@/app/model";

// Reconcile only independent edits. An overlapping change is never guessed.
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every((key) => equal(left[key], right[key]));
}
const overlap = Symbol("overlapping changes");
function choose<T>(base: T, draft: T, remote: T): T {
  if (equal(draft, base)) return remote;
  if (equal(remote, base) || equal(draft, remote)) return draft;
  throw overlap;
}
function fields<T extends object>(base: T, draft: T, remote: T): T {
  const result = { ...remote };
  for (const key of new Set([
    ...Object.keys(base),
    ...Object.keys(draft),
    ...Object.keys(remote),
  ]) as Set<keyof T>) {
    const value = choose(base[key], draft[key], remote[key]);
    if (value === undefined) delete result[key];
    else
      Object.defineProperty(result, key, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
  }
  return result;
}
function items(base: Item[], draft: Item[], remote: Item[]): Item[] {
  const maps = [base, draft, remote].map(
    (list) => new Map(list.map((item) => [item.id, item])),
  );
  const [b, d, r] = maps;
  const merged: Item[] = [];
  for (const id of new Set([...r.keys(), ...d.keys(), ...b.keys()])) {
    const old = b.get(id),
      local = d.get(id),
      saved = r.get(id);
    const value =
      old && local && saved
        ? fields(old, local, saved)
        : choose(old, local, saved);
    if (value) merged.push(value);
  }
  return merged;
}

export function reconcile(base: Data, draft: Data, remote: Data): Data | null {
  try {
    // Indexed data cannot safely be merged across unrelated course layouts.
    const courseLayout = choose(base.courses, draft.courses, remote.courses);
    if (
      !base.courses.every((code, i) => courseLayout[i] === code) &&
      !equal(draft.courses, remote.courses)
    ) {
      // An existing row was renamed or moved; keep the user's draft for review.
      throw overlap;
    }
    const {
      items: bi,
      logs: bl,
      links: bk,
      earned: _be,
      tables: _bt,
      rooms: _br,
      solo: _bs,
      courseIds: _bc,
      ...b
    } = base;
    const {
      items: di,
      logs: dl,
      links: dk,
      earned: _de,
      tables: _dt,
      rooms: _dr,
      solo: _ds,
      courseIds: _dc,
      ...d
    } = draft;
    const {
      items: ri,
      logs: rl,
      links: rk,
      earned,
      tables,
      rooms,
      solo,
      courseIds,
      ...r
    } = remote;
    return {
      ...fields(b, d, r),
      items: items(bi, di, ri),
      logs: fields(bl, dl, rl),
      links: fields(bk, dk, rk),
      earned,
      tables,
      rooms,
      solo,
      courseIds,
    };
  } catch (error) {
    if (error !== overlap) throw error;
    return null;
  }
}
