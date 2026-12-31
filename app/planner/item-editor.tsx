import { releaseDay } from "./release";
import { automaticReview, reviewStart, reviewDays } from "./study-plan";
import { add, fmt } from "@/app/dates";
import {
  isExam,
  newItem,
  statuses,
  types,
  type Data,
  type Item,
} from "@/app/model";
import { Button, footer } from "@/app/shell/ui";
import { Trash2 } from "lucide-react";
import React from "react";

export function ItemEditor({
  i,
  edit,
  notice,
  say,
  close,
  submit,
  today,
  initialDay,
  repeat,
  until,
  remove,
  data,
}: {
  i: Item;
  edit: (item: Item) => void;
  notice: string;
  say: (text: string) => void;
  close: () => void;
  submit: React.FormEventHandler<HTMLFormElement>;
  today: string;
  initialDay: string;
  repeat: string;
  until: (v: string) => void;
  remove: () => void;
  data: Data;
}) {
  const { courses, links } = data;
  function source(i: Item) {
    return (
      <select
        value={i.source}
        onChange={(e) => edit({ ...i, source: e.target.value })}
      >
        <option value="">Choose source</option>
        {[...Object.keys(links), "Other"].map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    );
  }

  const t = i.type,
    test = isExam(t),
    scheduled = test || t === "Class",
    link = ["Syllabus", "Material"].includes(t),
    assignment = t === "Assignment";
  const patch = (o: Partial<Item>) => {
    say("");
    edit({ ...i, ...o });
  };
  const field = (
    label: string,
    k: "title" | "date" | "time" | "assigned" | "prep" | "url" | "weight",
    type = "text",
    required = false,
    placeholder = "",
  ) => (
    <label>
      {label}
      <input
        type={type}
        value={k === "assigned" && !releaseDay(i) ? "" : i[k]}
        required={required}
        placeholder={placeholder}
        min={
          type === "number"
            ? 0
            : k === "date" && assignment
              ? releaseDay(i) || undefined
              : undefined
        }
        max={
          type === "number" ? 100 : k === "prep" && i.date ? i.date : undefined
        }
        step={type === "number" ? "any" : undefined}
        pattern={
          type === "url" ? "https?://.+" : k === "title" ? ".*\\S.*" : undefined
        }
        maxLength={k === "title" ? 160 : 1600}
        onChange={(e) =>
          patch({
            [k]: e.target.value,
            ...(k === "assigned" ? { releaseOrigin: "manual" as const } : {}),
          })
        }
      />
    </label>
  );
  return (
    <form onSubmit={submit}>
      <fieldset disabled={i.type === "Class" && i.status === "Attended"}>
        <div className="pair">
          <label>
            Course
            <select value={i.c} onChange={(e) => patch({ c: +e.target.value })}>
              {courses.map((n, c) => (
                <option key={n} value={c}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label>
            Type
            <select
              disabled={!!i.id}
              value={t}
              onChange={(e) => {
                const type = e.target.value;
                edit({
                  ...newItem(type, i.c, initialDay),
                  title: i.title,
                  source: i.source,
                  url: i.url,
                  notes: i.notes,
                  ...(isExam(type) && test
                    ? {
                        date: i.date,
                        time: i.time,
                        prep: i.prep,
                        prepMode: automaticReview(i) ? "auto" : "custom",
                        weight: i.weight,
                      }
                    : {}),
                });
              }}
            >
              {types.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </div>
        {field(
          "Title",
          "title",
          "text",
          true,
          assignment
            ? "e.g. Assignment 1"
            : test
              ? "e.g. " + t + " 1"
              : t + " title",
        )}
        {assignment && (
          <div className="pair">
            {field("Release date (if known)", "assigned", "date")}
            {field("Due date", "date", "date")}
          </div>
        )}
        {t === "Class" && (
          <div className="pair">
            <label>
              Room
              <input
                value={i.room || ""}
                onChange={(e) => patch({ room: e.target.value })}
              />
            </label>
            <label>
              End time
              <input
                type="time"
                required
                value={i.end || ""}
                onChange={(e) => patch({ end: e.target.value })}
              />
            </label>
          </div>
        )}
        {scheduled && (
          <div className="pair">
            {field("Date", "date", "date", true)}
            {field("Time", "time", "time", t === "Class")}
          </div>
        )}
        {t === "Class" && !i.id && (
          <label>
            Repeat weekly through (optional)
            <input
              type="date"
              min={i.date || today}
              max={add(i.date || today, 366)}
              value={repeat}
              onChange={(e) => until(e.target.value)}
            />
            <small>Repeat on this weekday, including holidays.</small>
          </label>
        )}
        {test && (
          <>
            <div className="pair">
              <label>
                Review start
                <select
                  value={automaticReview(i) ? "auto" : "custom"}
                  onChange={(e) => {
                    const mode = e.target.value === "auto" ? "auto" : "custom";
                    patch({
                      prepMode: mode,
                      prep: reviewStart({ ...i, prepMode: "auto" }) || today,
                    });
                  }}
                >
                  <option value="auto">Automatic</option>
                  <option value="custom">Custom date</option>
                </select>
              </label>

              <label>
                Target hours
                <input
                  required
                  type="number"
                  min=".25"
                  max="500"
                  step=".25"
                  value={i.minutes ? i.minutes / 60 : ""}
                  onChange={(e) =>
                    patch({
                      minutes: Math.round(+e.target.value * 60),
                      status: i.status === "Reviewed" ? "Reviewing" : i.status,
                    })
                  }
                />
              </label>
            </div>
            {automaticReview(i) ? (
              <p className="reviewRule" aria-live="polite">
                {reviewStart(i)
                  ? "Review starts " + fmt(reviewStart(i)) + " · "
                  : ""}
                {reviewDays(i)} days before the assessment.{" "}
                {i.type === "Test" && !Number(i.weight)
                  ? "Add a weight below to adjust the window."
                  : ""}
              </p>
            ) : (
              field("Review starts", "prep", "date", true)
            )}
            <label>
              Review minutes already done
              <input
                type="number"
                min="0"
                max={i.minutes}
                value={i.done || ""}
                placeholder="0"
                onChange={(e) =>
                  patch({ done: +e.target.value, status: "Reviewing" })
                }
              />
              <small>
                Use Log review on the exam plan to also count time in your study
                log.
              </small>
            </label>
          </>
        )}
        {assignment && (
          <div className="pair">
            {field("Due time", "time", "time")}
            {field("Weight (%)", "weight", "number")}
          </div>
        )}
        {(assignment || test || t === "Requirement") && (
          <label>
            Mark earned (%)
            <input
              type="number"
              min="0"
              max="100"
              step="any"
              placeholder="Ungraded"
              value={i.score ?? ""}
              onChange={(e) => patch({ score: e.target.value })}
            />
          </label>
        )}
        {t === "Class" && <label>Source{source(i)}</label>}
        {!link && t !== "Class" && (
          <div className="pair">
            <label>
              Status
              <select
                value={i.status}
                onChange={(e) =>
                  patch({
                    status: e.target.value,
                    ...(test && e.target.value === "Not started"
                      ? { done: 0 }
                      : {}),
                  })
                }
              >
                {statuses(t).map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            {test || t === "Requirement" ? (
              field("Weight (%)", "weight", "number")
            ) : (
              <label>Source{source(i)}</label>
            )}
          </div>
        )}
        {(link || test || t === "Requirement") && (
          <label>Source{source(i)}</label>
        )}
        {field(
          link ? "Link" : "Link (optional)",
          "url",
          "url",
          link,
          "https://",
        )}
        <label>
          Notes
          <textarea
            placeholder="Paste course information here"
            rows={3}
            value={i.notes}
            onChange={(e) => patch({ notes: e.target.value })}
          />
        </label>
      </fieldset>
      {i.type === "Class" && i.status === "Attended" && (
        <small>
          Verified attendance ·{" "}
          {i.checkedAt ? new Date(i.checkedAt).toLocaleString() : i.date}
        </small>
      )}
      {i.id && (
        <Button kind="danger remove" onClick={remove}>
          <Trash2 size={16} />
          Delete item
        </Button>
      )}
      {notice && (
        <p role="alert" className="danger">
          {notice}
        </p>
      )}
      {i.type === "Class" && i.status === "Attended" ? (
        <Button kind="ghost" onClick={close}>
          Close
        </Button>
      ) : (
        footer(i.id ? "Save changes" : "Add item", close)
      )}
    </form>
  );
}
