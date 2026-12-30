import React, { useEffect, useState } from "react";
import { sortDates, type Item } from "@/app/model";
import { deviceKey } from "@/app/client";

const kinds = ["Assignment", "Test", "Midterm", "Final"];
const labels = ["Assignments", "Tests & quizzes", "Midterms", "Final exams"];

export function TaskGroups({
  courses,
  items,
  allWork,
  render,
}: {
  courses: string[];
  items: Item[];
  allWork: Item[];
  render: (item: Item, all: boolean) => React.ReactNode;
}) {
  const [all, showAll] = useState(false);
  const [byCourse, group] = useState(false);
  const [filter, select] = useState("");
  useEffect(() => {
    try {
      group(localStorage.getItem(deviceKey("lockin_task_group")) === "course");
    } catch {}
  }, []);
  const headings = byCourse ? courses : labels;
  const options = byCourse ? labels : courses;
  const sections = headings.map(() => [] as Item[]);
  for (const item of all ? allWork : items) {
    const type = kinds.indexOf(item.type);
    const dimension = byCourse ? type : item.c;
    if (filter !== "" && dimension !== Number(filter)) continue;
    sections[byCourse ? item.c : type]?.push(item);
  }
  return (
    <>
      <div className="taskScope" role="group" aria-label="Task range">
        <button
          type="button"
          aria-pressed={!all}
          onClick={() => {
            showAll(false);
            select("");
          }}
        >
          This day · {items.length}
        </button>
        <button
          type="button"
          aria-pressed={all}
          onClick={() => {
            showAll(true);
            select("");
          }}
        >
          All work · {allWork.length}
        </button>
      </div>
      {(all || items.length > 0) && (
        <div className="taskControls">
          <select
            aria-label="Group tasks by"
            value={byCourse ? "course" : "type"}
            onChange={(e) => {
              const choice = e.target.value;
              group(choice === "course");
              select("");
              try {
                localStorage.setItem(deviceKey("lockin_task_group"), choice);
              } catch {}
            }}
          >
            <option value="type">By type</option>
            <option value="course">By course</option>
          </select>
          <select
            aria-label={
              byCourse ? "Filter by assessment type" : "Filter by course"
            }
            value={filter}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">{byCourse ? "All types" : "All courses"}</option>
            {options.map((name, index) => (
              <option key={name} value={index}>
                {name}
              </option>
            ))}
          </select>
        </div>
      )}
      {!all && !items.length ? (
        <p className="hint">No tasks for this day.</p>
      ) : (
        sections.every((section) => !section.length) && (
          <p className="hint">
            Nothing matches this filter.{" "}
            <button className="text" type="button" onClick={() => select("")}>
              Show all
            </button>
          </p>
        )
      )}
      {sections.map(
        (rows, n) =>
          rows.length > 0 && (
            <section className="taskSection" key={headings[n]}>
              <h3>
                {headings[n]} <span>{rows.length}</span>
              </h3>
              {rows
                .sort(
                  (a, b) =>
                    Number(!a.date) - Number(!b.date) || sortDates(a, b),
                )
                .map((item) => render(item, all))}
            </section>
          ),
      )}
    </>
  );
}
