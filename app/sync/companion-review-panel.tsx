import { isZeroUnitCourse } from "@/extension/course-code";
import { post } from "@/app/client";
import { clock } from "@/app/dates";
import type { Data } from "@/app/model";
import { sources } from "@/app/sync/companion";
import {
  reviewCourses,
  reviewKey,
  semesterKey,
  type Draft,
} from "@/app/sync/companion-review";
import { useState } from "react";
import { excludedCourse } from "./exclusions";

export function CompanionReview({
  data,
  refresh,
}: {
  data: Data;
  refresh: () => void;
}) {
  const draft = data.companionDraft;
  if (!draft || draft.term !== semesterKey(data)) return null;
  if (draft.configVersion !== data.syncConfigVersion)
    return (
      <section className="card">
        <p>
          Semester settings changed. Run Companion sync again before approving
          this preview.
        </p>
      </section>
    );
  return <Review key={draft.id} data={data} draft={draft} refresh={refresh} />;
}

function Review({
  data,
  draft,
  refresh,
}: {
  data: Data;
  draft: Draft;
  refresh: () => void;
}) {
  const available = draft.reports.filter(
    (r) => r.outcome === "partial" && (r.items.length || r.courses?.length),
  );
  const [sourceChoices, setSources] = useState<Record<string, boolean>>({});
  const selected = available.filter((r) => sourceChoices[r.source] !== false);
  const codes = reviewCourses({ ...draft, reports: selected });
  const allRows = selected.flatMap((r) =>
    r.items.map((row) => ({ ...row, portal: r.source })),
  );
  const [courseChoices, setCourses] = useState<Record<string, boolean>>({});
  const [itemChoices, setItems] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const archived = (c: string) =>
    data.archivedCourses?.includes(data.courses.indexOf(c));
  const blocked = (c: string) =>
    excludedCourse(data, c) || data.excluded?.includes(data.courses.indexOf(c));
  const courseOn = (c: string) =>
    !archived(c) && (courseChoices[c] ?? (!isZeroUnitCourse(c) && !blocked(c)));
  const itemOn = (k: string) => itemChoices[k] !== false;
  const count = allRows.filter(
    (i) => courseOn(i.course) && itemOn(reviewKey(i)),
  ).length;
  const done = selected.length > 0;
  const countCourses = new Set([...data.courses, ...codes.filter(courseOn)])
    .size;
  return (
    <section className="card importReview" aria-label="Review first import">
      <header>
        <h2>Review imported courses</h2>
        <small>
          {available.length}/{sources.length} usable sources
        </small>
      </header>
      <p>
        Choose what belongs in your planner. Unchecked courses and items stay
        excluded across all portals. Selecting a previously excluded course
        restores it for the selected sources. Zero-unit courses are unchecked by
        default. Archived courses cannot be restored here.
      </p>
      <div>
        {sources.map((source) => {
          const status = data.companionSources?.[source];
          const usable = available.some((r) => r.source === source);
          return (
            <label className="checkline" key={source}>
              <input
                type="checkbox"
                disabled={!usable}
                checked={usable && sourceChoices[source] !== false}
                onChange={(e) =>
                  setSources((v) => ({ ...v, [source]: e.target.checked }))
                }
              />
              <span>
                <strong>{source}</strong>
                <small>
                  {status?.currentAttempt?.outcome || "Not checked"}
                  {status?.lastUsable?.at
                    ? " · Last usable " +
                      new Date(status.lastUsable.at).toLocaleString()
                    : ""}
                  {status?.currentAttempt?.coverage?.complete === false
                    ? " · Incomplete coverage"
                    : ""}
                </small>
              </span>
            </label>
          );
        })}
      </div>
      <div className="actions">
        <button
          className="ghost"
          onClick={() =>
            setCourses(Object.fromEntries(codes.map((c) => [c, !archived(c)])))
          }
        >
          Include all courses
        </button>
        <button
          className="ghost"
          onClick={() => {
            setCourses(Object.fromEntries(codes.map((c) => [c, false])));
          }}
        >
          Exclude all courses
        </button>
      </div>
      {codes.map((c) => {
        const rows = allRows.filter((i) => i.course === c);
        return (
          <div key={c} className="cut">
            <label className="checkline">
              <input
                type="checkbox"
                disabled={archived(c)}
                checked={courseOn(c)}
                onChange={(e) =>
                  setCourses((v) => ({ ...v, [c]: e.target.checked }))
                }
              />
              <strong>{c}</strong> {rows.length} records
              {archived(c)
                ? " · Archived"
                : blocked(c)
                  ? " · Previously excluded"
                  : ""}
            </label>
            {rows.length > 0 && (
              <details>
                <summary>Review individual records</summary>
                <div className="actions">
                  <button
                    className="ghost"
                    disabled={!courseOn(c)}
                    onClick={() =>
                      setItems((v) => ({
                        ...v,
                        ...Object.fromEntries(
                          rows.map((i) => [reviewKey(i), true]),
                        ),
                      }))
                    }
                  >
                    Include all
                  </button>
                  <button
                    className="ghost"
                    disabled={!courseOn(c)}
                    onClick={() =>
                      setItems((v) => ({
                        ...v,
                        ...Object.fromEntries(
                          rows.map((i) => [reviewKey(i), false]),
                        ),
                      }))
                    }
                  >
                    Exclude all
                  </button>
                </div>
                {rows.map((i, index) => (
                  <label
                    className="checkline"
                    key={i.portal + reviewKey(i) + index}
                  >
                    <input
                      type="checkbox"
                      disabled={!courseOn(c)}
                      checked={courseOn(c) && itemOn(reviewKey(i))}
                      onChange={(e) =>
                        setItems((v) => ({
                          ...v,
                          [reviewKey(i)]: e.target.checked,
                        }))
                      }
                    />
                    <span>
                      <strong>{i.title}</strong>
                      <small>
                        {i.type} · {i.portal}
                        {i.identityConfidence === "text"
                          ? " · Title match"
                          : ""}
                        {i.url && (
                          <a href={i.url} target="_blank" rel="noreferrer">
                            {" "}
                            · Open source
                          </a>
                        )}
                        {i.date
                          ? " · " + i.date + " " + clock(i.time || "")
                          : ""}
                        {i.room ? " · " + i.room : ""}
                        {i.portal === "ChildsMath" &&
                        i.url?.includes("/announce.php")
                          ? " · Select the correct course and term in ChildsMath first"
                          : ""}
                        {i.type === "Assignment" && !i.assigned && !i.available
                          ? " · Release unknown"
                          : ""}
                        {i.schedulePattern
                          ? " · Weekly pattern; verify breaks"
                          : ""}
                      </small>
                    </span>
                  </label>
                ))}
              </details>
            )}
          </div>
        );
      })}
      {new Set(allRows.map(reviewKey)).size < allRows.length && (
        <p role="alert">
          Conflicting observations share a provider identity. Retry the source
          or exclude that record before confirming.
        </p>
      )}
      <p className="hint">
        {draft.reports
          .map(
            (r) =>
              r.source +
              ": " +
              (r.outcome === "partial"
                ? "checked"
                : r.outcome === "sign_in"
                  ? "sign in required"
                  : "not readable"),
          )
          .join(" · ")}
      </p>
      {!done && <p role="status">Select at least one usable source.</p>}
      {done && draft.reports.some((r) => r.outcome !== "partial") && (
        <p className="hint">
          Some portals were unavailable. You can sync again before confirming,
          or continue with the records found so far.
        </p>
      )}
      <button
        className="primary"
        disabled={busy || !done || countCourses > 16}
        onClick={async () => {
          setBusy(true);
          setMessage("");
          try {
            await post("companion", {
              action: "approve",
              draftId: draft.id,
              semesterId: data.semesterId,
              syncConfigVersion: data.syncConfigVersion,
              selectedSources: selected.map((r) => r.source),
              includeZero: codes.filter(
                (c) => isZeroUnitCourse(c) && courseChoices[c] === true,
              ),
              omitCourses: codes.filter((c) => !courseOn(c)),
              omitItems: [
                ...new Set(
                  allRows
                    .filter((i) => courseOn(i.course) && !itemOn(reviewKey(i)))
                    .map(reviewKey),
                ),
              ],
            });
            refresh();
          } catch (e) {
            setMessage((e as Error).message);
            refresh();
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy
          ? "Importing…"
          : "Confirm " +
            codes.filter(courseOn).length +
            " courses · " +
            count +
            " records"}
      </button>
      {countCourses > 16 && (
        <p role="alert">Select at most 16 active courses.</p>
      )}
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
