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
import { excludedCourse } from "@/app/sync/exclusions";
import { recordImport } from "@/app/sync/sync-history";
import { Upload } from "lucide-react";
import { useRef, useState } from "react";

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
    [replace, toggle] = useState(false),
    [previewScope, setPreviewScope] = useState("");
  const scope = JSON.stringify([
    source,
    course,
    data.semesterId,
    data.syncConfigVersion,
    data.start,
    data.finish,
    data.zone,
    data.courses,
    data.excluded,
    data.blockedCourses,
    data.archivedCourses,
  ]);
  const previewCurrent = previewScope === scope;
  const generation = useRef(0);
  function clearPreview() {
    generation.current++;
    list([]);
    setCalendar(null);
    setPreviewScope("");
    toggle(false);
    say("");
    return generation.current;
  }
  async function scan(raw: string, run = clearPreview()) {
    try {
      say("Reading…");
      const parsedCalendar = /BEGIN:VCALENDAR/.test(raw)
        ? await parseCalendarResult(raw, source, course, data)
        : null;
      if (run !== generation.current) return;
      const includesCourse = (c: number) =>
        !data.excluded?.includes(c) &&
        !data.archivedCourses?.includes(c) &&
        !!data.courses[c] &&
        !excludedCourse(data, data.courses[c]);
      const cancellationMarkers = parsedCalendar?.cancellations.filter(
        (x) => x.course === undefined || includesCourse(x.course),
      );
      setCalendar(
        parsedCalendar
          ? { ...parsedCalendar, cancellations: cancellationMarkers || [] }
          : null,
      );
      setPreviewScope(scope);
      const result = parsedCalendar
        ? parsedCalendar.items
        : source === "ChildsMath"
          ? parseImportantDates(raw, course, data)
          : parseLines(raw, source, course, data);
      const included = result.filter((x) => includesCourse(x.c));
      list(included);
      toggle(false);
      say(
        included.length || cancellationMarkers?.length
          ? included.length +
              " matches. " +
              (cancellationMarkers?.length || 0) +
              " explicit cancellation markers. Check before importing."
          : "No matching lines. Use dates like Jan 18 or YYYY-MM-DD and one event per line. Scanned PDFs need pasted text.",
      );
    } catch {
      if (run !== generation.current) return;
      say("Could not read this file. Try pasting text.");
      list([]);
      setCalendar(null);
    }
  }
  function apply() {
    if (!previewCurrent) return;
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
    generation.current++;
    list([]);
    setCalendar(null);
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
                clearPreview();
                choose(e.target.value);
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
                clearPreview();
                which(+e.target.value);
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
            const run = clearPreview();
            say("Extracting text…");
            try {
              const raw = await extractFile(f);
              if (run !== generation.current) return;
              set(raw);
              await scan(raw, run);
            } catch {
              if (run === generation.current)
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
            clearPreview();
            set(e.target.value);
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
        {previewCurrent &&
          (rows.length > 0 || !!calendar?.cancellations.length) && (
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
