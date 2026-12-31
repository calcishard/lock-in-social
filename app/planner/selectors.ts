import { releaseDay } from "./release";
import { isExam, isWork, sortDates, type Data, type Item } from "@/app/model";

export function indexPlanner(items: Item[]) {
  const classes = new Map<string, Item[]>(),
    exams: Item[] = [],
    upcoming: Item[] = [];
  for (const item of items) {
    if (item.type === "Class") {
      const day = classes.get(item.date) ?? [];
      day.push(item);
      classes.set(item.date, day);
    }
    if (isExam(item.type)) exams.push(item);
    if (item.date && item.status !== "Completed" && isWork(item.type))
      upcoming.push(item);
  }
  for (const entries of classes.values()) entries.sort(sortDates);
  return {
    exams: exams.sort(sortDates),
    upcoming: upcoming.sort((a, b) => a.date.localeCompare(b.date)),
    classes,
  };
}
function blank() {
  return {
    minutes: 0,
    reviewed: 0,
    att: 0,
    classes: 0,
    done: 0,
    started: 0,
    total: 0,
    logs: 0,
  };
}

export function progressFor(data: Data, from: string, to: string) {
  const contains = (d: string) => d >= from && d <= to;
  const byCourse = data.courses.map(blank);
  const logs = Object.entries(data.logs).filter(([key]) =>
    contains(key.slice(0, 10)),
  );
  for (const [k, log] of logs) {
    const m = byCourse[Number(k.slice(11))];
    if (!m) continue;
    m.minutes += log.mins;
    if (log.reviewed) m.reviewed++;
    if (log.reviewed || log.mins) m.logs++;
  }
  for (const item of data.items) {
    const m = byCourse[item.c];
    if (!m) continue;
    if (
      item.type === "Class" &&
      contains(item.date) &&
      !data.archivedCourses?.includes(item.c)
    ) {
      m.classes++;
      if (item.status === "Attended") m.att++;
    } else if (
      item.type === "Assignment" &&
      !!releaseDay(item) &&
      contains(releaseDay(item))
    ) {
      m.total++;
      if (item.status !== "Not started") m.started++;
      if (item.status === "Completed") m.done++;
    }
  }
  const total = blank();
  for (const m of byCourse)
    for (const key of Object.keys(total) as (keyof typeof total)[])
      total[key] += m[key];
  return { byCourse, total, logs: logs.sort(([a], [b]) => b.localeCompare(a)) };
}
