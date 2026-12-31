import { sortDates, type Data, type Item } from "@/app/model";
import { ItemRow } from "@/app/planner/item-row";
import { Button, CourseIcon, safe } from "@/app/shell/ui";
import { ExternalLink, Plus } from "lucide-react";
import React, { useMemo } from "react";

export function Course({
  data,
  selected,
  today,
  create,
  open,
  remove,
  children,
}: {
  data: Data;
  selected: number;
  today: string;
  create: (type: string) => void;
  open: (i: Item) => void;
  remove: (i: Item) => void;
  children: React.ReactNode;
}) {
  const { courses, names, links } = data;
  const here = useMemo(
    () => data.items.filter((i) => i.c === selected).sort(sortDates),
    [data.items, selected],
  );
  function coursePanel(title: string, ts: string[], placeholder: string) {
    const list = here
      .filter(
        (i) => ts.includes(i.type) && (i.type !== "Class" || i.date >= today),
      )

      .slice(0, ts.includes("Class") ? 6 : 500);
    return (
      <section className="card">
        <header>
          <h2>{title}</h2>
          <Button kind="text" onClick={() => create(ts[0])}>
            <Plus size={16} />
            Add
          </Button>
        </header>
        {list.length ? (
          list.map((i) => (
            <ItemRow key={i.id} i={i} open={open} remove={remove} />
          ))
        ) : (
          <p className="hint">{placeholder}</p>
        )}
        {ts.includes("Syllabus") && (
          <div className="resources">
            {Object.keys(links).map((s) => (
              <a key={s} href={safe(links[s])} target="_blank" rel="noreferrer">
                {s}
                <ExternalLink size={15} />
              </a>
            ))}
          </div>
        )}
      </section>
    );
  }
  return (
    <>
      <div className={"courseTitle c" + selected}>
        <CourseIcon c={selected} />
        <h2>{names[selected] || courses[selected]}</h2>
      </div>
      {children}
      <div className="grid equal">
        <div className="stack">
          {coursePanel(
            "Assignments & deadlines",
            ["Assignment"],
            "Add an assignment with its release date and deadline.",
          )}
          {coursePanel(
            "Tests & exams",
            ["Midterm", "Final", "Test"],
            "Add a test date to generate a review plan.",
          )}
          {coursePanel(
            "Classes",
            ["Class"],
            "Add a recurring class from your timetable.",
          )}
        </div>
        <div className="stack">
          {coursePanel(
            "Syllabus & materials",
            ["Syllabus", "Material"],
            "Save direct course links from your learning portals.",
          )}
          {coursePanel(
            "Requirements",
            ["Requirement"],
            "Record grading weights, required labs or other course rules.",
          )}
          {coursePanel(
            "Notes",
            ["Note"],
            "Keep lecture notes and mark them reviewed.",
          )}
        </div>
      </div>
    </>
  );
}
