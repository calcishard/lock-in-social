import { add, fmt, weekStart } from "@/app/dates";
import { type Data } from "@/app/model";
import { stats } from "@/app/planner/progress-math";
import { Streak, StreakScale } from "@/app/profile/study-profile";
import { Star } from "lucide-react";

export function Wins({
  data,
  today,
  full = false,
}: {
  data: Data;
  today: string;
  full?: boolean;
}) {
  const { xp, streak, activity } = stats(data, today);
  if (!full)
    return (
      <div className="wins">
        <Streak days={streak} compact />
        <span>
          <Star size={16} />
          {xp} XP
        </span>
      </div>
    );
  const dates = Array.from({ length: 91 }, (_, j) =>
    add(weekStart(today), j - 84),
  );
  return (
    <section className="card">
      <header>
        <h2>Consistency</h2>
        <Wins data={data} today={today} />
      </header>
      <p>
        Level {1 + Math.floor(xp / 100)} · {100 - (xp % 100)} XP to the next
        level
      </p>
      <div className="meter level">
        <div style={{ width: (xp % 100) + "%" }} />
      </div>
      <StreakScale days={streak} />
      <div className="heat">
        {dates.map((d) => (
          <span
            key={d}
            title={fmt(d) + " · " + (activity[d] ? "Active" : "No activity")}
            aria-label={fmt(d)}
            style={{
              background:
                d > today
                  ? "transparent"
                  : !activity[d]
                    ? "#493d45"
                    : activity[d] < 60
                      ? "#995174"
                      : activity[d] < 180
                        ? "#ed629f"
                        : "#ffacd1",
            }}
          />
        ))}
      </div>
      <small>
        {fmt(dates[0])} – {fmt(dates[90])} · Brighter squares mean more
        activity.
      </small>
      <details>
        <summary>How rewards work</summary>
        <p>
          Study or attend a class to keep your streak. Earn 1 XP per 5 minutes,
          up to 12 per course each day, plus 3 for reviewing. Check in for 15
          XP. Start an assignment for 5 XP and finish it for 20 more.
        </p>
      </details>
    </section>
  );
}
