import { clock, fmt } from "@/app/dates";
import { isExam, type Item } from "@/app/model";
import { Button } from "@/app/shell/ui";
import { useState } from "react";

export function Upcoming({
  upcoming,
  courses,
  today,
  open,
  expand,
}: {
  upcoming: Item[];
  courses: string[];
  today: string;
  open: (i: Item) => void;
  expand?: () => void;
}) {
  const [scope, filter] = useState("All");
  const all = !expand;
  const visible = all
    ? upcoming.filter(
        (x) =>
          scope === "All" ||
          (scope === "Assignments" ? x.type === "Assignment" : isExam(x.type)),
      )
    : upcoming.slice(0, 4);
  const events = (
    <>
      {all && (
        <div className="tabs">
          {["All", "Assignments", "Tests & exams"].map((s) => (
            <Button
              key={s}
              kind={s === scope ? "selected" : ""}
              onClick={() => filter(s)}
            >
              {s}
            </Button>
          ))}
        </div>
      )}
      {!visible.length && (
        <p className="hint">
          No upcoming dates. Add a deadline or test to get started.
        </p>
      )}
      {visible.map((i) => {
        const { date, title } = i;
        const desc = courses[i.c];
        const label = (
          <>
            <span
              className={"date-tile " + (date < today ? "late" : "c" + i.c)}
            >
              <span>{fmt(date, { month: "short" })}</span>
              {+date.slice(-2)}
            </span>
            <span>
              <strong>{title}</strong>
              <small>
                {date < today ? "Overdue · " : ""}
                {desc + " · " + i.type + (i.time ? " · " + clock(i.time) : "")}
              </small>
            </span>
          </>
        );
        return (
          <Button key={i.id} onClick={() => open(i)} kind="event">
            {label}
          </Button>
        );
      })}
    </>
  );
  if (!expand) return events;
  return (
    <section className="card upcoming">
      <header>
        <h2>Upcoming</h2>
        <Button kind="text" onClick={expand}>
          View all
        </Button>
      </header>
      {events}
    </section>
  );
}
