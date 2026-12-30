import { clock, localTime } from "@/app/dates";
import { type Data, type Item } from "@/app/model";
import { Button, CourseIcon } from "@/app/shell/ui";
import { Plus } from "lucide-react";

export function ClassList({
  classes,
  today,
  open,
  create,
  data,
}: {
  classes: Item[];
  today: string;
  open: (i: Item) => void;
  create: (type: string) => void;
  data: Data;
}) {
  const { courses, zone } = data;
  const now = localTime(zone);
  return (
    <section className="card">
      <header>
        <h2>Classes</h2>
        <Button kind="text" onClick={() => create("Class")}>
          <Plus size={16} />
          Add class
        </Button>
      </header>
      {classes.length ? (
        classes.map((i) => (
          <div className="entry" key={i.id}>
            <Button kind="rowmain" onClick={() => open(i)}>
              <CourseIcon c={i.c} />
              <span>
                <strong>{i.title}</strong>
                <small>
                  {courses[i.c]} · {clock(i.time) || "Time TBD"}
                  {i.end ? " – " + clock(i.end) : ""}
                  {i.room ? " · " + i.room : ""}
                </small>
              </span>
            </Button>
            <small>
              {i.status === "Attended"
                ? "✓ Attended"
                : i.date < today || (i.date === today && i.end && i.end <= now)
                  ? "Unconfirmed"
                  : "Scheduled"}
            </small>
          </div>
        ))
      ) : (
        <p className="hint">
          Add lectures, labs or tutorials from your timetable to track
          attendance.
        </p>
      )}
    </section>
  );
}
