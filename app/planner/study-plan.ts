import { add, days } from "@/app/dates";
import type { Data, Item } from "@/app/model";

// A missing test weight means a short quiz until an actual weight is entered.
// These thresholds affect scheduling only. Never infer a grade weight.
export function reviewDays(item: Item) {
  const weight = Number(item.weight);
  if (item.type === "Final" || item.type === "Midterm" || weight >= 20)
    return 14;
  return weight >= 10 ? 10 : 7;
}

export function automaticReview(item: Item) {
  // Earlier releases initialized prep and assigned to the creation day.
  // Keep distinct dates on older records as manual choices.
  return item.prepMode
    ? item.prepMode === "auto"
    : !item.prep || item.prep === item.assigned;
}

export function reviewStart(item: Item) {
  if (!item.date || !Number.isFinite(Date.parse(item.date))) return "";
  if (!automaticReview(item) && item.prep && item.prep <= item.date)
    return item.prep;
  return add(item.date, -reviewDays(item));
}

export function plan(i: Item, today: string) {
  const scheduled = reviewStart(i);
  const start = scheduled > today ? scheduled : today;
  const count = scheduled ? Math.max(0, days(start, i.date)) : 0;
  const rem =
    i.status === "Completed" || i.status === "Reviewed"
      ? 0
      : Math.max(0, i.minutes - i.done);
  const logged =
    start === today ? Math.min(i.history?.[today] || 0, i.done) : 0;
  const first =
    count > 0 ? Math.max(0, Math.ceil((rem + logged) / count) - logged) : 0;
  const pace = count > 1 ? Math.ceil((rem - first) / (count - 1)) : rem;
  function portion(day: string) {
    const step = days(start, day);
    if (!count || step < 0 || day >= i.date || !rem) return 0;
    if (!step) return first;
    return (
      Math.ceil(((rem - first) * step) / (count - 1)) -
      Math.ceil(((rem - first) * (step - 1)) / (count - 1))
    );
  }
  return { scheduled, start, count, rem, pace, portion, first, logged };
}

const bufferMinutes = 10;
const stepMinutes = 5;
const minutesSinceMidnight = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
function asTime(minutes: number) {
  return (
    String(Math.floor(minutes / 60)).padStart(2, "0") +
    ":" +
    String(minutes % 60).padStart(2, "0")
  );
}

export function slots(data: Data, day: string) {
  if (data.daily?.[day]) return data.daily[day];
  if (data.customTimes) return data.times;

  // Work in minutes throughout the search so midnight and buffers compare correctly.
  const classes = data.items
    .filter(
      (item) =>
        item.type === "Class" &&
        item.date === day &&
        item.time &&
        !data.archivedCourses?.includes(item.c),
    )
    .map(({ time, end }) => ({
      start: minutesSinceMidnight(time),
      end: minutesSinceMidnight(end || time),
    }));
  let available = 0;
  const latestStart = 1440 - data.goal;
  return data.times.map((preferred, c) => {
    if (data.archivedCourses?.includes(c)) return preferred;
    let start = Math.max(minutesSinceMidnight(preferred), available);
    while (
      start <= latestStart &&
      classes.some(
        (block) =>
          start + data.goal + bufferMinutes > block.start &&
          start - bufferMinutes < block.end,
      )
    )
      start += stepMinutes;
    available = start + data.goal + bufferMinutes;
    // Preserve the existing fallback if the day is full.
    return start <= latestStart ? asTime(start) : preferred;
  });
}

export function defaultTimes(n: number, goal: number) {
  const step = Math.min(goal + 15, Math.floor(900 / n));
  return Array.from({ length: n }, (_, i) => {
    const min = Math.min(600, 1380 - (n - 1) * step) + i * step;
    return asTime(min);
  });
}
