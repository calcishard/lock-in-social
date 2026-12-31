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

export function CompanionReview({
  data,
  refresh,
}: {
  data: Data;
  refresh: () => void;
}) {
  const draft = data.companionDraft;
  if (!draft || draft.term !== semesterKey(data)) return null;
  return <Review draft={draft} refresh={refresh} />;
}

function Review({ draft, refresh }: { draft: Draft; refresh: () => void }) {
  const codes = reviewCourses(draft);
  const allRows = draft.reports.flatMap((r) =>
    r.items.map((row) => ({ ...row, portal: r.source })),
  );
  const [courseChoices, setCourses] = useState<Record<string, boolean>>({});
  const [itemChoices, setItems] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const courseOn = (c: string) => courseChoices[c] ?? !isZeroUnitCourse(c);
  const itemOn = (k: string) => itemChoices[k] !== false;
  const count = allRows.filter(
    (i) => courseOn(i.course) && itemOn(reviewKey(i)),
  ).length;
  const done = draft.reports.length === sources.length;
  return (
    <section className="card importReview" aria-label="Review first import">
      <header>
        <h2>Review your first import</h2>
        <small>
          {draft.reports.length}/{sources.length} portals checked
        </small>
      </header>
      <p>
        Choose what belongs in your planner. Unchecked courses and items stay
        excluded from automatic sync. Zero-unit McMaster courses are unchecked
        by default; you can include them if you want.
      </p>
      <div className="actions">
        <button
          className="ghost"
          onClick={() =>
            setCourses(Object.fromEntries(codes.map((c) => [c, true])))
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
                checked={courseOn(c)}
                onChange={(e) =>
                  setCourses((v) => ({ ...v, [c]: e.target.checked }))
                }
              />
              <strong>{c}</strong> {rows.length} records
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
                        {i.date
                          ? " · " + i.date + " " + clock(i.time || "")
                          : ""}
                        {i.room ? " · " + i.room : ""}
                      </small>
                    </span>
                  </label>
                ))}
              </details>
            )}
          </div>
        );
      })}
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
      {!done && (
        <p role="status">
          Waiting for the other portals. Keep the extension running.
        </p>
      )}
      {done && draft.reports.some((r) => r.outcome !== "partial") && (
        <p className="hint">
          Some portals were unavailable. You can sync again before confirming,
          or continue with the records found so far.
        </p>
      )}
      <button
        className="primary"
        disabled={busy || !done}
        onClick={async () => {
          setBusy(true);
          setMessage("");
          try {
            await post("companion", {
              action: "approve",
              draftId: draft.id,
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
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
