import { releaseDay } from "./release";
import { add } from "@/app/dates";
import type { Data, Item } from "@/app/model";

export function marks(items: Item[], c: number) {
  const list = items.filter((i) => i.c === c && Number(i.weight) > 0);
  const graded = list.filter((i) => i.score !== undefined && i.score !== "");
  const weight = graded.reduce((a, i) => a + Number(i.weight), 0),
    earned = graded.reduce(
      (a, i) => a + (Number(i.score) * Number(i.weight)) / 100,
      0,
    );
  const avg = weight ? (earned * 100) / weight : null;
  return {
    list,
    avg,
    weight,
    earned,

    planned: list.reduce((a, i) => a + Number(i.weight), 0),
  };
}

export function stats(data: Data, today: string) {
  const activity: Record<string, number> = {};
  let xp = 0;
  for (const [k, s] of Object.entries(data.logs)) {
    const d = k.slice(0, 10);
    if (d > today || !s.mins) continue;
    activity[d] = (activity[d] || 0) + s.mins;
    xp += Math.floor(Math.min(60, s.mins) / 5) + (s.reviewed ? 3 : 0);
  }
  for (const i of data.items) {
    if (i.type === "Class" && i.status === "Attended") {
      activity[i.date] = (activity[i.date] || 0) + 1;
      xp += 15;
    }
    if (i.type === "Assignment" && (!releaseDay(i) || releaseDay(i) <= today))
      xp += i.status === "Completed" ? 25 : i.status === "Started" ? 5 : 0;
  }
  let streak = 0;
  for (
    let d = activity[today] ? today : add(today, -1);
    activity[d];
    d = add(d, -1)
  )
    streak++;
  return { xp, streak, activity };
}
