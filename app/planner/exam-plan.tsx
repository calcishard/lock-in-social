import { add, clock, duration, fmt } from "@/app/dates";
import { type Data, type Item } from "@/app/model";
import { plan, automaticReview, reviewDays } from "@/app/planner/study-plan";
import { Button, CourseIcon, Meter } from "@/app/shell/ui";
import { Pencil, Plus } from "lucide-react";
import { TaskSourceButton } from "./task-row";
import { taskLinks } from "./task-links";

export function ExamPlan({
  replace,
  data,
  today,
  exams,
  create,
  open,
  review,
}: {
  data: Data;
  replace: (item: Item) => void;
  today: string;
  exams: Item[];
  create: (type?: string, c?: number) => void;
  open: (i: Item) => void;
  review: (i: Item, n: number) => void;
}) {
  const { courses, goal } = data;
  const sourceLink = taskLinks(data.items, courses, data.links);
  function examCard({
    i,
    schedule: p,
  }: {
    i: Item;
    schedule: ReturnType<typeof plan>;
  }) {
    const past = i.date < today,
      over = i.status === "Completed";
    return (
      <section key={i.id} className="card exam">
        <header>
          <div className="rowmain">
            <CourseIcon c={i.c} />
            <span>
              <h2>{i.title}</h2>
              <small>
                {courses[i.c]} · {i.type} · {fmt(i.date)} {clock(i.time)}
              </small>
            </span>
          </div>
          <TaskSourceButton link={sourceLink(i)} />
          <Button kind="icon" title="Edit exam" onClick={() => open(i)}>
            <Pencil size={18} />
          </Button>
        </header>
        <div className="apart">
          <strong>{i.status}</strong>
          <span>
            {duration(i.done)} / {duration(i.minutes)}
          </span>
        </div>
        <Meter value={i.done} max={i.minutes} />
        {!over && !past && !!p.rem && !!p.scheduled && (
          <small className="reviewStart">
            {p.scheduled > today
              ? "Review starts "
              : p.scheduled === today
                ? "Review starts today · "
                : "Review window opened "}
            {fmt(p.scheduled)} ·{" "}
            {automaticReview(i) ? reviewDays(i) + "-day plan" : "Custom date"}
            {i.weight ? " · " + i.weight + "%" : ""}
          </small>
        )}
        {!over && (
          <p>
            {past
              ? "Exam date passed. Update the date or mark it completed."
              : !p.rem
                ? "Review target reached."
                : !p.count
                  ? duration(p.rem) + " remaining before the exam today."
                  : p.logged && p.count > 1
                    ? (p.first
                        ? duration(p.first) + " left today. "
                        : "Today’s target reached. ") +
                      "Then about " +
                      duration(p.pace) +
                      " a day for " +
                      (p.count - 1) +
                      (p.count === 2 ? " day." : " days.")
                    : p.count === 1
                      ? "Review " +
                        duration(p.rem) +
                        " on " +
                        fmt(p.start) +
                        "."
                      : "Review about " +
                        duration(p.pace) +
                        " a day for " +
                        p.count +
                        " days starting " +
                        fmt(p.start) +
                        "."}
          </p>
        )}
        {i.notes && <p className="hint">{i.notes}</p>}
        {!over && (
          <div className="actions">
            {!!p.rem && (
              <Button
                kind="soft"
                onClick={() => {
                  review(i, Math.min(p.rem, p.first || p.pace));
                }}
              >
                Log review
              </Button>
            )}
            <Button
              kind="ghost"
              onClick={() => replace({ ...i, status: "Completed" })}
            >
              Mark completed
            </Button>
          </div>
        )}
      </section>
    );
  }
  const plans = exams.map((i) => ({ i, schedule: plan(i, today) }));
  return (
    <>
      <div className="lead">
        <div>
          <h2>Midterms, tests & finals</h2>
          <p>
            Quizzes and tests get 7 days of review, 10 days at 10% or more, and
            14 days at 20% or more. Midterms and finals get 14 days. Each
            session counts toward your daily course goal.
          </p>
        </div>
        <Button kind="primary" onClick={() => create("Midterm")}>
          <Plus size={18} />
          Add exam
        </Button>
      </div>
      {exams.length ? (
        <div className="grid equal">{plans.map(examCard)}</div>
      ) : (
        <section className="card">
          <h2>Plan your first review</h2>
          <p className="hint">
            Choose a course, exam date and study target. Your daily plan will
            adjust as you log time.
          </p>
          {courses.map((name, c) => (
            <div className="entry" key={name}>
              <div className="rowmain">
                <CourseIcon c={c} />
                <strong>{name}</strong>
              </div>
              <Button kind="text" onClick={() => create("Midterm", c)}>
                <Plus size={16} />
                Add exam
              </Button>
            </div>
          ))}
        </section>
      )}
      <section className="card">
        <header>
          <h2>Next 7 days</h2>
        </header>
        {Array.from({ length: 7 }, (_, j) => {
          const d = add(today, j),
            active = plans
              .map(({ i, schedule }) => ({ i, minutes: schedule.portion(d) }))
              .filter((entry) => entry.minutes > 0);
          const totals = courses.map(() => 0);
          for (const { i, minutes } of active) totals[i.c] += minutes;
          return (
            <div className="dayline" key={d}>
              <strong>
                {fmt(d, { weekday: "short", day: "numeric", month: "short" })}
              </strong>
              <div>
                {active.length ? (
                  active.map(({ i, minutes }) => (
                    <Button
                      key={i.id}
                      kind={"pill c" + i.c}
                      onClick={() => open(i)}
                    >
                      {i.title} · {duration(minutes)}
                    </Button>
                  ))
                ) : (
                  <small>No exam review</small>
                )}
                {totals.some((total) => total > goal) && (
                  <small className="danger">
                    Extra time needed beyond the daily course goal
                  </small>
                )}
              </div>
            </div>
          );
        })}
      </section>
    </>
  );
}
