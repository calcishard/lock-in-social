import { add, duration, fmt } from "@/app/dates";
import { isExam, type Data, type Item } from "@/app/model";
import { forecast } from "@/app/planner/pace";
import {
  ChartNoAxesColumn,
  Check,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useMemo, useState } from "react";

export function Workload({
  data,
  today,
  save,
  open,
  day,
  setDay,
}: {
  data: Data;
  today: string;
  save: (data: Data) => void;
  open: (i: Item) => void;
  day: string;
  setDay: (d: string) => void;
}) {
  const { dates, late, cap } = useMemo(
    () => forecast(data, today),
    [data, today],
  );
  const [edit, pick] = useState("");
  const index = Math.max(
      0,
      dates.findIndex((d) => d.date === day),
    ),
    selected = dates[index];
  if (!selected) return null;
  const offset = Math.floor(index / 14) * 14;
  const total = selected.parts.reduce((sum, p) => sum + p.minutes, 0);
  function log(i: Item, n: number) {
    const done = Math.min(i.minutes, i.done + n);
    const status = isExam(i.type)
      ? done === i.minutes
        ? "Reviewed"
        : "Reviewing"
      : "Started";
    save({
      ...data,
      items: data.items.map((x) =>
        i.id !== x.id
          ? x
          : {
              ...i,
              history: { ...i.history, [today]: (i.history?.[today] || 0) + n },
              done,
              status,
            },
      ),
    });
  }
  return (
    <section className="card pilot loadmap">
      <header>
        <h2>
          <ChartNoAxesColumn size={19} /> Workload
        </h2>
        <small>{duration(cap)} daily budget</small>
      </header>
      <div className="heatHead">
        <button
          className="icon"
          aria-label="Previous fortnight"
          disabled={!offset}
          onClick={() => setDay(add(dates[0].date, offset - 14))}
        >
          <ChevronLeft />
        </button>
        <strong>
          {fmt(dates[offset].date)} –{" "}
          {fmt(dates[Math.min(offset + 13, dates.length - 1)].date)}
        </strong>
        <button
          aria-label="Next fortnight"
          className="icon"
          disabled={offset + 14 >= dates.length}
          onClick={() => setDay(add(dates[0].date, offset + 14))}
        >
          <ChevronRight />
        </button>
      </div>
      <div className="heatDays">
        {dates.slice(offset, offset + 14).map((d) => {
          const mins = cap - d.left + Math.max(0, d.logged - cap);
          return (
            <button
              key={d.date}
              aria-label={
                fmt(d.date) +
                ", " +
                mins +
                " minutes planned or logged, " +
                d.overflow +
                " minutes unplaced"
              }
              aria-pressed={selected === d}
              onClick={() => setDay(d.date)}
              className={d.overflow ? "over" : ""}
              style={{
                background:
                  "color-mix(in srgb,var(--highlight) " +
                  Math.min(46, Math.round((mins / cap) * 46)) +
                  "%,var(--base))",
              }}
            >
              <small>
                {fmt(d.date, { weekday: "short" })} {+d.date.slice(-2)}
              </small>
              <b>
                {mins ? mins + "m" : "–"}
                {d.overflow ? " !" : ""}
              </b>
            </button>
          );
        })}
      </div>
      <div className="cut">
        <strong>
          {fmt(selected.date)} ·{" "}
          {total ? duration(total) + " to do" : "No planned work"}
        </strong>
        <small>{duration(selected.logged)} logged</small>
      </div>
      {selected.overflow > 0 && (
        <p role="status">
          {duration(selected.overflow)} won’t fit. Start earlier, adjust
          estimates or increase your budget.
        </p>
      )}
      {selected.parts.map(({ item: i, minutes: n }) => (
        <div key={i.id} className="loadRow">
          <button className="rowmain" onClick={() => open(i)}>
            <span>
              <strong>{i.title}</strong>
              <small>
                {data.courses[i.c]} · Due {fmt(i.date)} ·{" "}
                {duration(i.minutes - i.done)} left
              </small>
            </span>
          </button>
          <button
            className="text"
            onClick={() => pick(edit === i.id ? "" : i.id)}
          >
            {n} min
          </button>
          {selected.date === today && (
            <button
              className="ghost"
              title="Apply this portion to task progress only"
              onClick={() => log(i, n)}
            >
              <Check size={15} /> Done
            </button>
          )}
          {edit === i.id && (
            <form
              className="cut"
              onSubmit={(e) => {
                e.preventDefault();
                const value = Number(new FormData(e.currentTarget).get("mins"));
                save({
                  ...data,
                  items: data.items.map((x) =>
                    x === i ? { ...i, minutes: value } : x,
                  ),
                });
                pick("");
              }}
            >
              <label>
                Total estimate in minutes
                <input
                  type="number"
                  name="mins"
                  min={Math.max(1, i.done)}
                  max={6000}
                  defaultValue={i.minutes}
                  required
                />
              </label>
              <button className="ghost">Update</button>
            </form>
          )}
        </div>
      ))}
      {late.length > 0 && (
        <details>
          <summary>Past due · {late.length}</summary>
          {late.map((i) => (
            <button className="text" key={i.id} onClick={() => open(i)}>
              {i.title} · {fmt(i.date)}
            </button>
          ))}
        </details>
      )}
      <details>
        <summary>Adjust daily budget &amp; see how it works</summary>
        <p>
          These tasks fit inside your study time. Unfinished minutes roll
          forward automatically until the deadline. The plan aims to finish the
          day before. Tap a minute estimate to edit it. Done records task
          progress only. Use the timer for study hours and mark submissions
          complete yourself.
        </p>
        <form
          className="cut"
          onSubmit={(e) => {
            e.preventDefault();
            save({
              ...data,
              budget: +String(new FormData(e.currentTarget).get("time")),
            });
          }}
        >
          <label>
            Minutes per day
            <input
              type="number"
              name="time"
              required
              min={5}
              max={720}
              defaultValue={cap}
            />
          </label>
          <button className="ghost">Set budget</button>
        </form>
      </details>
    </section>
  );
}
