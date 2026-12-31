import { add, clock, fmt } from "@/app/dates";
import { type Item } from "@/app/model";
import { Button } from "@/app/shell/ui";

export function Timetable({
  selectedWeek,
  classes,
  open,
  courses,
  openImports,
  openDay,
}: {
  selectedWeek: string;
  classes: (day: string) => Item[];
  courses: string[];
  open: (item: Item) => void;
  openImports: () => void;
  openDay: (day: string) => void;
}) {
  return (
    <section className="card">
      <header>
        <h2>Weekly timetable</h2>
        <Button kind="text" onClick={openImports}>
          Import calendar
        </Button>
      </header>
      {Array.from({ length: 7 }, (_, j) => {
        const d = add(selectedWeek, j);
        const events = classes(d);
        return (
          <div key={d} className="dayline">
            <button className="text" onClick={() => openDay(d)}>
              {fmt(d, {
                weekday: "short",
                day: "numeric",
                month: "short",
              })}
            </button>
            <div>
              {events.length ? (
                events.map((i) => (
                  <button
                    className="classpill"
                    key={i.id}
                    onClick={() => open(i)}
                  >
                    <strong>
                      {courses[i.c]} · {i.title}
                    </strong>
                    <small>
                      {clock(i.time)} – {clock(i.end || "")} · {i.room}
                      {i.schedulePattern
                        ? " · Weekly pattern (verify breaks)"
                        : ""}
                    </small>
                  </button>
                ))
              ) : (
                <small>No scheduled classes</small>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
