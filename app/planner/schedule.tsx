import { clock, duration } from "@/app/dates";
import { study, type Data, type Study } from "@/app/model";
import { slots } from "@/app/planner/study-plan";
import { type Active } from "@/app/planner/timer";
import type { Navigate } from "@/app/shell/navigation";
import { Button, CourseIcon, Meter } from "@/app/shell/ui";
import { Check, Pencil, Play, Settings2, StopCircle } from "lucide-react";
import { useMemo } from "react";

export function Schedule({
  data,
  d,
  detail = false,
  timer,
  go,
  settings,
  stop,
  start,
  session,
  updateLog,
}: {
  data: Data;
  d: string;
  detail?: boolean;
  timer: Active | null;
  go: Navigate;
  settings: () => void;
  stop: () => void;
  start: (c: number, d: string) => void;
  session: (c: number, d: string) => void;
  updateLog: (d: string, c: number, b: Study) => void;
}) {
  const { courses, goal } = data;
  const list = useMemo(() => {
    const times = slots(data, d);
    return courses
      .map((name, c) => {
        const log = study(data, d, c);
        return { name, c, ...log, time: log.time || times[c] };
      })
      .filter((s) => !data.archivedCourses?.includes(s.c))
      .sort((a, b) => a.time.localeCompare(b.time));
  }, [courses, data, d]);
  const mins = list.reduce((total, s) => total + Math.min(s.mins, goal), 0);
  return (
    <section className="card schedule">
      <header>
        <h2>{detail ? "Study sessions" : "Today’s plan"}</h2>
        {detail ? (
          <Button kind="text" onClick={settings}>
            <Settings2 size={16} />
            Schedule
          </Button>
        ) : (
          <Button kind="text" onClick={() => go("daily")}>
            Open planner
          </Button>
        )}
      </header>
      <div className="goal">
        <Meter value={mins} max={goal * list.length} />
        <span>
          {mins ? duration(mins) : "0h"} / {duration(goal * list.length)}
        </span>
      </div>
      {list.map((s) => {
        const complete = s.mins >= goal,
          active = timer?.day === d && timer.c === s.c;
        return (
          <div
            className={"session c" + s.c + " " + (complete ? "checked" : "")}
            key={s.c}
          >
            <Button
              kind="box"
              title={
                (complete ? "Undo study for " : "Complete goal for ") + s.name
              }
              onClick={() => {
                if (active) {
                  stop();
                  return;
                }
                if (complete && s.mins > goal) {
                  session(s.c, d);
                  return;
                }
                updateLog(d, s.c, {
                  ...study(data, d, s.c),
                  mins: complete ? 0 : goal,
                });
              }}
            >
              {complete && <Check size={15} />}
            </Button>
            <Button kind="rowmain" onClick={() => session(s.c, d)}>
              <CourseIcon c={s.c} />
              <span>
                <strong>{s.name}</strong>
                <small>
                  {clock(s.time)} <b>·</b>{" "}
                  {s.mins ? duration(s.mins) + " logged" : duration(goal)}
                  {s.reviewed ? " · Reviewed" : ""}
                </small>
              </span>
            </Button>
            {complete ? (
              <Button
                title="Edit study log"
                kind="icon"
                onClick={() => session(s.c, d)}
              >
                <Pencil size={17} />
              </Button>
            ) : (
              <Button
                kind={"play " + (active ? "active" : "")}
                title={
                  (active ? "Finish timer for " : "Start timer for ") + s.name
                }
                onClick={() => (active ? stop() : start(s.c, d))}
              >
                {active ? (
                  <StopCircle size={18} />
                ) : (
                  <Play size={16} fill="currentColor" />
                )}
              </Button>
            )}
          </div>
        );
      })}
    </section>
  );
}
