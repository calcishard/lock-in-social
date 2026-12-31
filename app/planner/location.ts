import { localTime, todayISO } from "@/app/dates";
import type { Data, Item } from "@/app/model";

export const inClass = (i: Item, date = todayISO(), time = localTime()) =>
  i.type === "Class" &&
  i.date === date &&
  !!i.time &&
  !!i.end &&
  i.time <= time &&
  i.end > time;
export const attendanceEligible = (
  data: Data,
  i: Item,
  date: string,
  time: string,
) => !data.archivedCourses?.includes(i.c) && inClass(i, date, time);
export const locKey = (i: Item) =>
  i.c + "|" + (i.group || i.title) + "|" + (i.room || "").trim().toLowerCase();
export type Point = { lat: number; lon: number };
export function distance(a: Point, b: Point) {
  const rad = Math.PI / 180;
  return (
    12742000 *
    Math.asin(
      Math.min(
        1,
        Math.sqrt(
          Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
            Math.cos(a.lat * rad) *
              Math.cos(b.lat * rad) *
              Math.sin(((b.lon - a.lon) * rad) / 2) ** 2,
        ),
      ),
    )
  );
}
export const radius = 40;
