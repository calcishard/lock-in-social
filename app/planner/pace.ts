import { releaseDay } from "./release";
import { reviewStart } from "./study-plan";
import { add, days } from "@/app/dates";
import { isExam, isWork, study, type Data, type Item } from "@/app/model";

export type Portion = { item: Item; minutes: number };
export function forecast(data: Data, today: string) {
  const start = today > data.start ? today : data.start;
  const cap =
    data.budget ||
    Math.min(
      240,
      data.goal *
        data.courses.filter((_, c) => !data.archivedCourses?.includes(c))
          .length,
    );
  const dates = Array.from(
    { length: Math.max(0, Math.min(367, 1 + days(start, data.finish))) },
    (_, i) => {
      const date = add(start, i);
      const logged = data.courses.reduce(
        (a, _, c) => a + study(data, date, c).mins,
        0,
      );
      return {
        date,
        logged,
        left: Math.max(0, cap - logged),
        parts: [] as Portion[],
        overflow: 0,
      };
    },
  );
  const work = data.items
    .filter(
      (i) =>
        !data.archivedCourses?.includes(i.c) &&
        isWork(i.type) &&
        i.date &&
        i.status !== "Completed" &&
        i.status !== "Reviewed",
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const late = work.filter((i) => i.date < start);
  for (const i of work) {
    if (i.date < start || i.date > data.finish) continue;
    const from = isExam(i.type) ? reviewStart(i) : releaseDay(i);
    if (!from) continue;
    // Leave the due date clear unless it is the only possible work day.
    const first = Math.max(0, days(start, from));
    const due = days(start, i.date);
    if (first > due || (isExam(i.type) && first === due)) continue;
    const active = dates.slice(first, Math.max(first + 1, due));
    if (!active.length) continue;
    let left = Math.max(0, Math.round(i.minutes - i.done));
    const assigned = new Map<(typeof active)[number], number>();
    function give(day: (typeof active)[number], n: number) {
      const take = Math.min(n, left, day.left);
      if (take > 0) {
        day.left -= take;
        left -= take;
        assigned.set(day, (assigned.get(day) || 0) + take);
      }
    }
    for (const [n, d] of active.entries()) {
      const history = n === 0 ? Math.min(i.history?.[d.date] || 0, i.done) : 0;
      give(
        d,
        Math.max(
          0,
          Math.ceil((left + history) / (active.length - n)) - history,
        ),
      );
    }
    for (const d of active) {
      if (!left) break;
      give(d, left);
    }
    for (const [d, minutes] of assigned) d.parts.push({ item: i, minutes });
    if (left) active[active.length - 1].overflow += left;
  }
  return { dates, late, cap };
}
