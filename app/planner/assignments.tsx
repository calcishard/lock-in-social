import { releaseDay } from "./release";
import { TaskGroups } from "./task-groups";
import { isWork, type Data, type Item } from "@/app/model";
import { TaskRow } from "./task-row";
import { taskLinks } from "./task-links";
import { plan } from "@/app/planner/study-plan";
import type { Navigate } from "@/app/shell/navigation";
import { Button } from "@/app/shell/ui";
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
  const sourceLink = taskLinks(data.items, courses, data.links);
  const assignments = data.items.filter(
    (i) =>
      i.type === "Assignment" &&
      (releaseDay(i) === d ||
        (d === today &&
          !!releaseDay(i) &&
          releaseDay(i) < d &&
          i.status === "Not started")),
  );
  const currentAssignments = assignments.filter(
    (i) => !data.archivedCourses?.includes(i.c),
  );
  const released = new Set(currentAssignments);
  const reviewMinutes = new Map(
    exams.map((i) => [i, plan(i, today).portion(d)]),
  );
  const reviews = exams.filter((i) => (reviewMinutes.get(i) ?? 0) > 0),
    due = data.items.filter(
      (i) =>
        isWork(i.type) &&
        i.date === d &&
        !released.has(i) &&
        !data.archivedCourses?.includes(i.c),
    );
  const allWork = data.items.filter((i) => isWork(i.type));
  return always || allWork.length > 0 ? (
    <section className="card">
      <header>
        <h2>Assignments & review</h2>
        <Button kind="text" onClick={() => create()}>
          <Plus size={16} />
          Add
        </Button>
      </header>
      {allWork.length > 0 && (
        <TaskGroups
          key={d}
          courses={courses}
          allWork={allWork}
          items={[...currentAssignments, ...reviews, ...due]}
          render={(i) => (
            <TaskRow
              key={i.id}
              item={i}
              course={courses[i.c]}
              link={sourceLink(i)}
              minutes={reviewMinutes.get(i) ?? 0}
              today={today}
              selectedDay={d}
              open={open}
              replace={replace}
              review={review}
              examPlan={() => go("exams")}
            />
          )}
        />
      )}
      {!allWork.length && (
        <p className="hint">
          Add your first assignment, quiz or exam to get started.
        </p>
      )}
    </section>
  ) : null;
}
