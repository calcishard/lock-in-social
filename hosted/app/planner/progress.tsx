import { add, duration, fmt, weekStart } from "@/app/dates";
import { type Data } from "@/app/model";
import { progressFor } from "@/app/planner/selectors";
import type { Navigate } from "@/app/shell/navigation";
import { Button, CourseIcon } from "@/app/shell/ui";
import {
  BookOpenCheck,
  ClipboardCheck,
  Clock3,
  Pencil,
  School,
} from "lucide-react";
import React, { useMemo, useState } from "react";

export function Progress({
  data,
  day,
  today,
  go,
  session,
  selected,
  picker,
}: {
  data: Data;
  day: string;
  today: string;
  go: Navigate;
  session: (c: number, d: string) => void;
  selected?: number;
  picker?: React.ReactNode;
}) {
  const [range, period] = useState("week");
  const { courses, goal } = data;
  const since =
      range === "week"
        ? weekStart(selected === undefined ? day : today)
        : "0000-00-00",
    to = range === "week" ? add(since, 6) : "9999-99-99";
  const { total, byCourse, logs } = useMemo(
    () => progressFor(data, since, to),
    [data, since, to],
  );
  const m = selected === undefined ? total : byCourse[selected];
  const figures = [
    {
      icon: Clock3,
      label: "Study time",
      value: m.minutes ? duration(m.minutes) : "0h",
      sub:
        range === "week"
          ? "/ " +
            duration((selected === undefined ? courses.length : 1) * 7 * goal)
          : "",
    },
    {
      icon: School,
      label: "Classes attended",
      value: m.att,
      sub: "/ " + m.classes,
    },
    {
      icon: ClipboardCheck,
      label: "Assignments done",
      value: m.done,
      sub: "/ " + m.total,
    },
    {
      icon: BookOpenCheck,
      label: "Sessions reviewed",
      value: m.reviewed,
      sub: "/ " + m.logs,
    },
  ];
  const summary = (
    <section className="card summary">
      <header>
        <h2>
          {range === "week"
            ? weekStart(today) === since
              ? "This week"
              : "Week of " + fmt(since)
            : "Semester progress"}
        </h2>
        <select
          aria-label="Progress range"
          value={range}
          onChange={(e) => period(e.target.value)}
        >
          <option value="week">Weekly</option>
          <option value="term">All dates</option>
        </select>
      </header>
      <div className="figures">
        {figures.map(({ icon: I, label, value, sub }, j) => (
          <div key={label}>
            <span className={"c" + j + " mini"}>
              <I size={19} />
            </span>
            <div>
              <small>{label}</small>
              <strong>
                {value} <span>{sub}</span>
              </strong>
            </div>
          </div>
        ))}
      </div>
      <p className="hint">
        {m.started} of {m.total} assignments started, including {m.done}{" "}
        completed.{" "}
        {range === "week" ? "Assignments are grouped by release week." : ""}
      </p>
    </section>
  );
  if (selected !== undefined) return summary;
  return (
    <>
      {range === "week" && picker}
      {summary}
      <section className="card">
        <header style={{ flexWrap: "wrap" }}>
          <h2>Course progress</h2>
        </header>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                {[
                  "Course",
                  "Study time",
                  "Attended",
                  "Started",
                  "Completed",
                  "Reviewed",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {courses.map((s, c) => {
                const m = byCourse[c];
                return (
                  <tr key={s}>
                    <td>
                      <Button kind="rowmain" onClick={() => go(c)}>
                        <CourseIcon c={c} />
                        {s}
                      </Button>
                    </td>
                    <td>{duration(m.minutes)}</td>
                    <td>
                      {m.att} / {m.classes}
                    </td>
                    <td>
                      {m.started} / {m.total}
                    </td>
                    <td>
                      {m.done} / {m.total}
                    </td>
                    <td>
                      {m.reviewed} / {m.logs}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <section className="card">
        <h2>Study log</h2>
        {!logs.length && (
          <p className="hint">
            Check off a session or log time in the planner to see it here.
          </p>
        )}
        {logs.map(([k, b]) => (
          <Button
            key={k}
            kind="entry full"
            onClick={() => session(+k.slice(11), k.slice(0, 10))}
          >
            <span>
              <strong>{courses[+k.slice(11)]}</strong>
              <small>
                {fmt(k.slice(0, 10))} · {duration(b.mins)} ·{" "}
                {b.reviewed ? "Reviewed" : "To review"}
              </small>
              {b.notes && <span className="excerpt">{b.notes}</span>}
            </span>
            <Pencil size={16} />
          </Button>
        ))}
      </section>
    </>
  );
}
