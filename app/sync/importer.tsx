import { clock, todayISO } from "@/app/dates";
import { type Data, type Item } from "@/app/model";
import { parseImportantDates } from "@/app/sync/childsmath";
import {
  extractFile,
  parseCalendarResult,
  reconcileCalendar,
  parseLines,
} from "@/app/sync/imports";
import type { CalendarResult } from "./calendar";
import { merge } from "@/app/sync/merge";
import { recordImport } from "@/app/sync/sync-history";
import { Upload } from "lucide-react";
import { useState } from "react";

export function Importer({
  data,
  save,
}: {
  data: Data;
  save: (v: Data) => void;
}) {
  const { courses } = data;
  const [source, choose] = useState("Coursework"),
    [course, which] = useState(0),
    [text, set] = useState(""),
    [rows, list] = useState<Item[]>([]),
    [calendar, setCalendar] = useState<CalendarResult | null>(null),
    [message, say] = useState(""),
    [replace, toggle] = useState(false);
  async function scan(raw: string) {
    try {
      say("Reading…");
      const parsedCalendar = /BEGIN:VCALENDAR/.test(raw)
        ? await parseCalendarResult(raw, source, course, data)
        : null;
      setCalendar(parsedCalendar);
      const result = parsedCalendar
        ? parsedCalendar.items
        : source === "ChildsMath"
          ? parseImportantDates(raw, course, data)
          : parseLines(raw, source, course, data);
      const included = result.filter((x) => !data.excluded?.includes(x.c));
      list(included);
      toggle(false);
      say(
        included.length || parsedCalendar?.cancellations.length
          ? included.length +
              " matches. " +
              (parsedCalendar?.cancellations.length || 0) +
              " explicit cancellation markers. Check before importing."
          : "No matching lines. Use dates like Jan 18 or YYYY-MM-DD and one event per line. Scanned PDFs need pasted text.",
      );
    } catch (e) {
      say("Could not read this file. Try pasting text.");
      list([]);
      setCalendar(null);
    }
  }
  function apply() {
    const replacedCourses = new Set(
      rows.filter((x) => x.type === "Class").map((x) => x.c),
    );
    const base =
      replace && !calendar
        ? {
            ...data,
            items: data.items.filter(
              (i) =>
                i.type !== "Class" ||
                i.status === "Attended" ||
                !i.imported ||
                i.source !== source ||
                !replacedCourses.has(i.c),
            ),
          }
        : data;
    let result;
    try {
      const input = rows.filter((x) => !data.excluded?.includes(x.c));
      result = calendar
        ? reconcileCalendar(
            base,
            { ...calendar, items: input },
            source,
            todayISO(data.zone),
          )
        : merge(base, input, true);
    } catch (e) {
      say((e as Error).message);
      return;
    }
    // Replacing classes may also remove items before merge sees them.
    if (result.changed || base.items.length !== data.items.length)
      save(
        result.added ||
          result.updated ||
          result.held ||
          base.items.length !== data.items.length
          ? recordImport(
              result.data,
              source,
              result.added,
              result.updated,
              result.held,
            )
          : result.data,
      );
    say(
      result.added +
        " added · " +
        result.updated +
        " updated · " +
        result.held +
        " date changes to review above.",
    );
    list([]);
    set("");
    toggle(false);
  }
  return (
    <>
      <section className="card">
        <header>
          <h2>Import coursework</h2>
          <Upload size={19} />
        </header>
        <p>
          Choose the source, then drop in a calendar export, a text-based
          syllabus PDF or copied deadlines. Review the matches before saving.
        </p>
        <div className="pair field">
          <label>
            Source
            <select
              value={source}
              onChange={(e) => {
                choose(e.target.value);
                list([]);
              }}
            >
              {[
                "Coursework",
                "Timetable",
                "Avenue",
                "Mosaic",
                "SimpleSyllabus",
                "ChildsMath",
              ].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Default course
            <select
              value={course}
              onChange={(e) => {
                which(+e.target.value);
                list([]);
              }}
            >
              {courses.map((s, c) => (
                <option key={s} value={c}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </div>
        <input
          aria-label="Choose file"
          type="file"
          accept=".pdf,.txt,.ics,.csv"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            say("Extracting text…");
            try {
              const raw = await extractFile(f);
              set(raw);
              await scan(raw);
            } catch {
              say("Unable to extract text. Paste course information below.");
            }
            e.target.value = "";
          }}
        />
        <textarea
          rows={4}
          aria-label="Paste deadlines"
          placeholder={
            source === "ChildsMath"
              ? "Assignment\tRelease Date\tDue Date\nAssignment 1\tJan 10\tJan 18 11:59 PM"
              : "Assignment 1 due January 18 11:59 PM 10%\nMidterm February 25 20%"
          }
          value={text}
          onChange={(e) => {
            set(e.target.value);
            list([]);
          }}
        />
        <div className="actions">
          <button
            className="primary"
            disabled={!text}
            onClick={() => scan(text)}
          >
            Find items
          </button>
          <small>Files are parsed in your browser.</small>
        </div>
        <p className="hint" role="status">
          {message}
        </p>
        {(rows.length > 0 || !!calendar?.cancellations.length) && (
          <>
            <div className="results">
              {rows.map((i) => (
                <div key={i.id} className="entry full">
                  <span>
                    <strong>{i.title}</strong>
                    <small>
                      {courses[i.c]} · {i.type} {i.weight && i.weight + "%"}{" "}
                      {i.date} {clock(i.time)} {i.room}
                      {i.source === "ChildsMath" &&
                        i.sourceKey &&
                        " · Released " + i.assigned}
                      {i.type === "Assignment" &&
                        !i.assigned &&
                        " · Release unknown"}
                    </small>
                  </span>
                  <button
                    className="text"
                    onClick={() => list(rows.filter((x) => x !== i))}
                  >
                    Exclude
                  </button>
                </div>
              ))}
            </div>
            {!calendar &&
              ["Mosaic", "Timetable"].includes(source) &&
              rows.some((i) => i.type === "Class") && (
                <label className="checkline">
                  <input
                    type="checkbox"
                    checked={replace}
                    onChange={(e) => toggle(e.target.checked)}
                  />
                  Replace classes imported from this source for the selected
                  courses. Attended classes are kept.
                </label>
              )}
            <button className="primary" onClick={apply}>
              Import {rows.length} items
            </button>
          </>
        )}
      </section>
      <section className="card">
        <h2>Last import</h2>
        <p className="hint">
          {data.sync
            ? new Date(data.sync).toLocaleString()
            : "No coursework imported yet."}
        </p>
      </section>
    </>
  );
}
