import { fmt, todayISO } from "@/app/dates";
import { type Data, type Question } from "@/app/model";
import { BookOpen } from "lucide-react";
import { useState } from "react";

type Props = { data: Data; save: (d: Data) => void };
export function Practice({ data, save }: Props) {
  const { courses } = data;
  const [c, which] = useState(0),
    [test, start] = useState<Question[]>([]),
    [answers, answer] = useState<number[]>([]),
    [done, finish] = useState(false);
  const custom = data.practice?.filter((q) => q.c === c) || [];
  const score = answers.filter((x, i) => x === test[i].correct).length;
  function begin() {
    const pool = custom;
    start(
      [...pool]
        .sort(() => Math.random() - 0.5)
        .slice(0, 10)
        .map((q) => {
          const opts = q.options
            .map((text, n) => ({ text, n }))
            .sort(() => Math.random() - 0.5);
          return {
            ...q,
            options: opts.map((o) => o.text),
            correct: opts.findIndex((o) => o.n === q.correct),
          };
        }),
    );
    answer([]);
    finish(false);
  }
  const complete = test.every((_, j) => answers[j] !== undefined);
  return (
    <>
      <section className="card">
        <header>
          <h2>Practice exam</h2>
          <BookOpen size={21} />
        </header>
        <select
          aria-label="Practice course"
          value={c}
          onChange={(e) => {
            which(+e.target.value);
            start([]);
            finish(false);
          }}
        >
          {courses.map((s, j) => (
            <option key={s} value={j}>
              {s}
            </option>
          ))}
        </select>
        <p className="hint">
          {custom.length
            ? custom.length + " questions ready."
            : "Add a question below to start your first practice set."}
        </p>
        <div className="actions">
          <button className="primary" disabled={!custom.length} onClick={begin}>
            {test.length ? "New attempt" : "Start practice"}
          </button>
          {done && (
            <strong>
              {score} / {test.length} correct
            </strong>
          )}
        </div>
        {test.map((q, j) => (
          <div className="question" key={j}>
            <strong>
              {j + 1}. {q.q}
            </strong>
            {q.options.map((s, n) => (
              <button
                key={n}
                disabled={done}
                className={
                  (answers[j] === n ? "chosen " : "") +
                  (done && n === q.correct ? "right" : "")
                }
                onClick={() => {
                  const next = answers.slice();
                  next[j] = n;
                  answer(next);
                }}
              >
                {String.fromCharCode(65 + n)}. {s}
                {done && n === q.correct && " ✓"}
              </button>
            ))}
            {done && <p>{q.why}</p>}
          </div>
        ))}
        {!!test.length && !done && (
          <button
            className="primary"
            disabled={!complete}
            onClick={() => {
              finish(true);
              save({
                ...data,
                attempts: [
                  ...(data.attempts || []),
                  {
                    c,
                    day: todayISO(data.zone),
                    total: test.length,
                    right: score,
                  },
                ],
              });
            }}
          >
            Grade my answers
          </button>
        )}
        {done && (
          <h2>
            Score · {score} / {test.length}
          </h2>
        )}
      </section>
      <section className="card">
        <h2>Add a practice question</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const val = (k: string) => String(f.get(k) || "").trim();
            if (!val("q") || !val("right") || !val("wrong")) return;
            save({
              ...data,
              practice: [
                ...(data.practice || []),
                {
                  c,
                  q: val("q"),
                  options: [val("right"), val("wrong")],
                  correct: 0,
                  why: val("why"),
                },
              ],
            });
            e.currentTarget.reset();
          }}
        >
          <label>
            Question
            <input name="q" required />
          </label>
          <div className="pair">
            <label>
              Correct answer
              <input name="right" required />
            </label>
            <label>
              Alternative
              <input name="wrong" required />
            </label>
          </div>
          <label>
            Explanation
            <input name="why" />
          </label>
          <button className="primary">Add to {courses[c]}</button>
        </form>
      </section>
      <section className="card">
        <h2>Past attempts</h2>
        {data.attempts?.length ? (
          [...data.attempts].reverse().map((a, j) => (
            <div key={j} className="entry full">
              <span>
                {courses[a.c]} · {fmt(a.day)}
              </span>
              {a.right} / {a.total}
            </div>
          ))
        ) : (
          <p className="hint">Your results will appear here.</p>
        )}
      </section>
    </>
  );
}
