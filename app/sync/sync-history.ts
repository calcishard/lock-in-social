import type { Data, Item } from "@/app/model";

export type RecordLine = {
  time: string;
  source: string;
  added: number;
  updated: number;
  held: number;
};
export type Conflict = { oldId: string; incoming: Item };
export function recordImport(
  data: Data,
  source: string,
  added: number,
  updated: number,
  held = 0,
): Data {
  const time = new Date().toISOString();
  return {
    ...data,
    sync: time,
    trail: [
      { time, source, added, updated, held },
      ...(data.trail || []),
    ].slice(0, 30),
  };
}
