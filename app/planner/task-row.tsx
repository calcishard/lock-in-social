import { releaseDay } from "./release";
import { ExternalLink } from "lucide-react";
import type { Item } from "@/app/model";
import { clock, duration, fmt } from "@/app/dates";
import type { TaskLink } from "./task-links";
import { CourseIcon } from "@/app/shell/ui";

export function TaskSourceButton({ link }: { link?: TaskLink }) {
  return link ? (
    <a
      className="icon taskSourceLink"
      href={link.href}
      target="_blank"
      rel="noopener noreferrer"
      title={link.label}
      aria-label={link.label}
    >
      <ExternalLink size={16} />
    </a>
  ) : null;
}

export function TaskRow({
  item,
  course,
  link,
  minutes,
  today,
  selectedDay,
  open,
  replace,
  review,
  examPlan,
}: {
  item: Item;
  course: string;
  link?: TaskLink;
  minutes: number;
  today: string;
  selectedDay: string;
  open: (item: Item) => void;
  replace: (item: Item) => void;
  review: (item: Item, minutes: number) => void;
  examPlan: () => void;
}) {
  const assignment = item.type === "Assignment";
  const finished = item.status === "Completed" || item.status === "Reviewed";
  const available = !!releaseDay(item) && releaseDay(item) <= today;
  const start = assignment && item.status === "Not started";
  const date = item.date
    ? fmt(item.date) + (item.time ? " " + clock(item.time) : "")
    : "TBD";
  const action = finished
    ? item.status
    : assignment
      ? start
        ? available
          ? "Start"
          : "View"
        : "Complete"
      : minutes > 0 && selectedDay === today
        ? "Log time"
        : "Exam plan";
  function act() {
    if (finished) open(item);
    else if (assignment && start && !available) open(item);
    else if (assignment)
      replace({ ...item, status: start ? "Started" : "Completed" });
    else if (minutes > 0 && selectedDay === today) review(item, minutes);
    else examPlan();
  }
  return (
    <div className="entry taskRow">
      <button className="rowmain" type="button" onClick={() => open(item)}>
        <CourseIcon c={item.c} />
        <span className="taskDetails">
          <strong>
            {start && available ? "Start " : ""}
            {item.title}
          </strong>
          <small>
            {course} · {assignment ? "Due " : item.type + " · "}
            {date}
            {assignment && !releaseDay(item) ? " · Release unknown" : ""}
            {!assignment && minutes > 0 ? " · Review " + duration(minutes) : ""}
          </small>
        </span>
      </button>
      <div className="taskRowActions">
        <TaskSourceButton link={link} />
        <button type="button" className="soft" onClick={act}>
          {action}
        </button>
      </div>
    </div>
  );
}
