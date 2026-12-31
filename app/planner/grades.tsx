import { type Data, type Item } from "@/app/model";
import { marks } from "@/app/planner/progress-math";
import { useState } from "react";

export function Grades({
  data,
  open,
  create,
}: {
  data: Data;
  open: (i: Item) => void;
  create: (c: number) => void;
}) {
  const { courses } = data;
  const [target, set] = useState(85);
  const results = courses.map((_, c) => marks(data.items, c)),
    graded = results.filter((m) => m.avg !== null && m.planned <= 100);
  return (
    <>
      <section className="card">
        <header>
          <div>
            <small>Term average</small>
            <h1>
              {graded.length
                ? (
                    graded.reduce((a, m) => a + m.avg!, 0) / graded.length
                  ).toFixed(2)
                : "—"}{" "}
              %
            </h1>
          </div>
          <label>
            Target %
            <input
              type="number"
              min="0"
              max="100"
              value={target}
              onChange={(e) => set(Math.min(100, Math.max(0, +e.target.value)))}
            />
          </label>
        </header>
        <p>
          Based on graded work in {graded.length} of {courses.length}{" "}
          equal-credit courses. Your estimate changes as marks arrive.
        </p>
        <small>
          Enter each weight once. If every assignment is graded separately,
          leave the overall assignment category unweighted.
        </small>
      </section>
      <div className="grid equal">
        {results.map((m, c) => (
          <section key={c} className="card">
            <header>
              <h2>{courses[c]}</h2>
              <button className="text" onClick={() => create(c)}>
                + Assessment
              </button>
            </header>
            <h2>{m.avg === null ? "No marks yet" : m.avg.toFixed(1) + "%"}</h2>
            <p className={m.planned > 100 ? "danger" : ""}>
              {m.weight}% graded · {m.planned}% entered
            </p>
            <small>
              {m.planned > 100
                ? "Weights exceed 100%. Check duplicate entries."
                : m.weight === 100
                  ? m.earned >= target
                    ? "Target reached"
                    : "Below target"
                  : target - m.earned > 100 - m.weight
                    ? "Target outside the remaining weight."
                    : Math.max(
                        0,
                        ((target - m.earned) * 100) / (100 - m.weight),
                      ).toFixed(1) +
                      "% needed on remaining work for " +
                      target +
                      "%."}
            </small>
            {m.list.map((i) => (
              <button className="entry full" key={i.id} onClick={() => open(i)}>
                <span>
                  {i.title}
                  <small>{i.weight}% of course</small>
                </span>
                <strong>
                  {i.score !== undefined && i.score !== ""
                    ? i.score + "%"
                    : "Add mark"}
                </strong>
              </button>
            ))}
          </section>
        ))}
      </div>
    </>
  );
}
