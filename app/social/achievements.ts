import { add, weekStart } from "@/app/dates";
import { type Data } from "@/app/model";
import { stats } from "@/app/planner/progress-math";

export const medals = [
  ["spark", "First spark", "Log 5 minutes of study.", "minutes", 5, 0, "bolt"],
  [
    "hour",
    "In the zone",
    "Study for one hour in a day.",
    "bestDay",
    60,
    0,
    "clock",
  ],
  ["recall", "Second look", "Review a study session.", "reviews", 1, 0, "book"],
  [
    "company",
    "Better together",
    "Study at a table with someone for 5 minutes.",
    "together",
    5,
    0,
    "users",
  ],
  ["ship", "Sent it", "Complete an assignment.", "work", 1, 0, "send"],
  ["triple", "Triple play", "Keep a 3-day streak.", "chain", 3, 0, "flame"],
  [
    "practice",
    "Rehearsal",
    "Finish a practice set.",
    "attempts",
    1,
    0,
    "target",
  ],
  [
    "perfect",
    "Full house",
    "Hit every course goal in a single day.",
    "all",
    1,
    1,
    "crown",
  ],
  ["week", "Seven up", "Keep a 7-day streak.", "chain", 7, 1, "flame"],
  ["ten", "Deep focus", "Log 10 hours of study.", "minutes", 600, 1, "moon"],
  ["sprint", "On a roll", "Complete 10 assignments.", "work", 10, 1, "send"],
  [
    "quiz",
    "Sharp eye",
    "Ace a practice set with at least five questions.",
    "ace",
    1,
    1,
    "target",
  ],
  [
    "notes",
    "Total recall",
    "Review 25 study sessions.",
    "reviews",
    25,
    2,
    "book",
  ],
  [
    "steady",
    "Clockwork",
    "Hit every course goal on 14 different days.",
    "all",
    14,
    2,
    "clock",
  ],
  [
    "fifty",
    "Fifty hours",
    "Log 50 hours of study.",
    "minutes",
    3000,
    2,
    "orbit",
  ],
  [
    "regular",
    "Library regular",
    "Finish 10 study room sessions of at least 25 minutes.",
    "visits",
    10,
    2,
    "book",
  ],
  ["month", "Wildfire", "Keep a 30-day streak.", "chain", 30, 2, "flame"],
  [
    "hundred",
    "Centurion",
    "Log 100 hours of study.",
    "minutes",
    6000,
    3,
    "crown",
  ],
  ["quarter", "Solar flare", "Keep a 90-day streak.", "chain", 90, 3, "flame"],
  [
    "cosmos",
    "Event horizon",
    "Log 500 hours of study.",
    "minutes",
    30000,
    3,
    "orbit",
  ],
] as const;
export const rarity = ["Bronze", "Silver", "Gold", "Prismatic"];
export function milestones(data: Data, day: string) {
  const { activity, xp, streak } = stats(data, day);
  let chain = 0,
    n = 0,
    last = "",
    minutes = 0,
    reviews = 0,
    weekly = 0;
  for (const d of Object.keys(activity).sort()) {
    n = last && add(last, 1) === d ? n + 1 : 1;
    chain = Math.max(chain, n);
    last = d;
  }
  const daily: Record<string, number> = {},
    met: Record<string, number> = {};
  const monday = weekStart(day);
  for (const [key, s] of Object.entries(data.logs)) {
    const d = key.slice(0, 10);
    if (d > day || s.mins <= 0) continue;
    minutes += s.mins;
    daily[d] = (daily[d] || 0) + s.mins;
    if (s.mins >= data.goal) met[d] = (met[d] || 0) + 1;
    if (s.reviewed) reviews++;
  }
  for (const [d, m] of Object.entries(daily))
    if (d >= monday) weekly += Math.min(240, m);
  const work = data.items.filter(
    (i) =>
      i.type === "Assignment" && i.status === "Completed" && i.assigned <= day,
  ).length;
  const attempts = data.attempts?.filter((a) => a.day <= day) || [];
  const metrics = {
    together: data.tables?.best || 0,
    visits: data.tables?.visits || 0,
    minutes,
    bestDay: Math.max(0, ...Object.values(daily)),
    reviews,
    work,
    chain,
    attempts: attempts.length,
    all: Object.values(met).filter((x) => x === data.courses.length).length,
    ace: attempts.some((a) => a.right === a.total && a.total >= 5) ? 1 : 0,
  };
  const awards = { ...data.earned };
  for (const [id, , , stat, goal] of medals)
    if (metrics[stat] >= goal) awards[id] ??= day;
  return { metrics, awards, weekly, streak, level: 1 + Math.floor(xp / 100) };
}
