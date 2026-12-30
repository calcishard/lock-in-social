import { clock, duration, fmt } from "@/app/dates";
import { isWork, type Data, type Item } from "@/app/model";
import { ItemRow } from "@/app/planner/item-row";
import { plan } from "@/app/planner/study-plan";
import type { Navigate } from "@/app/shell/navigation";
import { Button, CourseIcon } from "@/app/shell/ui";
import { Plus } from "lucide-react";

export function Assignments({
  data,
  today,
  exams,
  create,
  open,
  review,
  go,
  replace,
  d,
  always = false,
}: {
  data: Data;
  today: string;
  exams: Item[];
  create: (type?: string, c?: number) => void;
  open: (i: Item) => void;
  review: (i: Item, n: number) => void;
  go: Navigate;
  replace: (i: Item) => void;
  d: string;
  always?: boolean;
}) {
  const { courses } = data;
  function reviewRow(i: Item, d: string) {
    const p = plan(i, today);
    return (
      <div className="entry" key={i.id}>
        <Button kind="rowmain" onClick={() => open(i)}>
          <CourseIcon c={i.c} />
          <span>
            <strong>{i.title}</strong>
            <small>
              {courses[i.c]} · Review {duration(p.portion(d))}
            </small>
          </span>
        </Button>
        {d === today ? (
          <Button
            kind="soft"
            onClick={() => {
              review(i, p.portion(d));
            }}
          >
            Log time
          </Button>
        ) : (
          <Button kind="text" onClick={() => go("exams")}>
            Exam plan
          </Button>
        )}
      </div>
    );
  }
  const assignments = data.items.filter(
    (i) =>
      i.type === "Assignment" &&
      (i.assigned === d ||
        (d === today && i.assigned < d && i.status === "Not started")),
  );
  const released = new Set(assignments);
  const reviews = exams.filter((i) => plan(i, today).portion(d) > 0),
    due = data.items.filter(
      (i) => isWork(i.type) && i.date === d && !released.has(i),
    );
  return always || assignments.length + reviews.length + due.length > 0 ? (
    <section className="card">
      <header>
        <h2>Assignments & review</h2>
        <Button kind="text" onClick={() => create()}>
          <Plus size={16} />
          Add
        </Button>
      </header>
      {assignments.map((i) => (
        <div className="entry" key={i.id}>
          <Button kind="rowmain" onClick={() => open(i)}>
            <CourseIcon c={i.c} />
            <span>
              <strong>
                {i.status === "Not started" ? "Start " : ""}
                {i.title}
              </strong>
              <small>
                {courses[i.c]} ·{" "}
                {i.date
                  ? "Due " + fmt(i.date) + " " + clock(i.time)
                  : "Due date TBD"}
              </small>
            </span>
          </Button>
          <Button
            kind="soft"
            onClick={() =>
              i.status === "Completed"
                ? open(i)
                : replace({
                    ...i,
                    status:
                      i.status === "Not started" ? "Started" : "Completed",
                  })
            }
          >
            {i.status === "Not started"
              ? "Start"
              : i.status === "Started"
                ? "Complete"
                : "Completed"}
          </Button>
        </div>
      ))}
      {due.map((i) => (
        <ItemRow key={i.id} i={i} open={open} />
      ))}
      {reviews.map((i) => reviewRow(i, d))}
      {!assignments.length && !reviews.length && !due.length && (
        <p className="hint">
          New assignments appear on their release date. Exam review is scheduled
          around your remaining workload.
        </p>
      )}
    </section>
  ) : null;
}
