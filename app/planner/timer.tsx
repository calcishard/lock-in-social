import { elapsedAt, type Active } from "@/app/planner/solo-timer";
export type { Active } from "@/app/planner/solo-timer";
import { duration } from "@/app/dates";
import { Logo } from "@/app/shell/logo";
import { Button } from "@/app/shell/ui";
import {
  Check,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  StopCircle,
} from "lucide-react";
import { useEffect, useState } from "react";

export function seconds(a: Active) {
  return Math.floor(elapsedAt(a, Date.now()) / 1000);
}

export function Running({
  courses,
  goal,
  a,
  toggle,
  stop,
}: {
  courses: string[];
  goal: number;
  a: Active;
  toggle: () => void;
  stop: () => void;
}) {
  const [mini, minimize] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!a.start) return;
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [a.start]);
  const n = Math.max(0, seconds(a));
  const display =
    String(Math.floor(n / 60)).padStart(2, "0") +
    ":" +
    String(n % 60).padStart(2, "0");
  if (!mini)
    return (
      <div className="focusMode" role="dialog" aria-label="Study timer">
        <div className="focusHead">
          <Logo size={46} label="Lock In!" />
          <Button kind="ghost" onClick={() => minimize(true)}>
            <Minimize2 size={17} />
            Minimize
          </Button>
        </div>
        <div className="dial">
          <svg viewBox="0 0 300 300" aria-hidden="true">
            <circle cx="150" cy="150" r="143" stroke="#363636" fill="none" />
            <circle
              cx="150"
              cy="150"
              r="143"
              pathLength={goal * 60}
              fill="none"
              stroke="white"
              strokeDasharray={goal * 60}
              strokeLinecap="round"
              strokeDashoffset={goal * 60 - Math.min(n, goal * 60)}
            />
          </svg>
          <strong>{courses[a.c]}</strong>
          <div>{display}</div>
          <span>
            {!a.start
              ? "Paused"
              : n >= goal * 60
                ? "Goal reached"
                : "Focus session · " + duration(goal)}
          </span>
        </div>
        <div className="actions">
          <Button onClick={toggle} kind="ghost">
            {a.start ? <Pause size={18} /> : <Play size={18} />}
            {a.start ? "Pause" : "Resume"}
          </Button>
          <Button kind="primary" onClick={stop}>
            <Check size={18} />
            Finish
          </Button>
        </div>
      </div>
    );
  return (
    <div className="running">
      <Button title="Expand timer" kind="icon" onClick={() => minimize(false)}>
        <Maximize2 size={18} />
      </Button>
      <strong>{courses[a.c]}</strong>
      <span>
        {String(Math.floor(n / 60)).padStart(2, "0")}:
        {String(n % 60).padStart(2, "0")}
      </span>
      <Button title={a.start ? "Pause" : "Resume"} kind="icon" onClick={toggle}>
        {a.start ? <Pause /> : <Play />}
      </Button>
      <Button kind="ghost" onClick={stop}>
        <StopCircle size={18} />
        Finish
      </Button>
    </div>
  );
}
