import { removeItems } from "@/app/sync/exclusions";
import { add, fmt } from "@/app/dates";
import type { Data } from "@/app/model";
import {
  isExam,
  key,
  newItem,
  study,
  type Item,
  type Study,
} from "@/app/model";
import { ItemEditor } from "@/app/planner/item-editor";
import {
  automaticReview,
  reviewStart,
  defaultTimes,
  slots,
} from "@/app/planner/study-plan";
import { Upcoming } from "@/app/planner/upcoming";
import { ProfileEditor, useAppearance } from "@/app/profile/profile-editor";
import type { Page } from "@/app/shell/navigation";
import { Button, CourseIcon, Dialog, ds, footer, safe } from "@/app/shell/ui";
import { Plus } from "lucide-react";
import React, { useState } from "react";

type Modal =
  | ""
  | "appearance"
  | "item"
  | "events"
  | "delete"
  | "review"
  | "session"
  | "settings";
export function usePlannerDialogs({
  data,
  save,
  today,
  day,
  page,
  setMenu,
  appearance,
  upcoming,
  notice,
  say,
}: {
  data: Data;
  save: (data: Data) => void;
  today: string;
  day: string;
  page: Page;
  setMenu: (open: boolean) => void;
  appearance: ReturnType<typeof useAppearance>;
  upcoming: Item[];
  notice: string;
  say: (message: string) => void;
}) {
  const { courses, items, goal, zone } = data;
  const selected = typeof page === "number" ? page : 0;
  const [modal, show] = useState<Modal>(""),
    [item, edit] = useState<Item | null>(null),
    [block, setBlock] = useState<Study>({
      mins: 0,
      reviewed: false,
      notes: "",
    }),
    [course, setCourse] = useState(0),
    [sessionDate, setSessionDate] = useState(""),
    [times, setTimes] = useState<string[]>([]),
    [repeat, setRepeat] = useState(""),
    [minutes, setMinutes] = useState(0);
  function review(i: Item, n: number) {
    edit(i);
    setMinutes(n);
    show("review");
  }
  const close = () => {
    say("");
    show("");
  };
  const settings = () => {
    setMenu(false);
    setTimes([...data.times]);
    show("settings");
  };
  function open(i: Item) {
    say("");
    edit({ ...i });
    setRepeat("");
    show("item");
  }
  function removeItem(i: Item) {
    edit(i);
    show("delete");
  }
  function create(type = "Assignment", c = selected) {
    open(newItem(type, c, page === "daily" ? day : today));
  }
  function replace(i: Item) {
    save({ ...data, items: items.map((x) => (x.id === i.id ? i : x)) });
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!item) return;
    const i = { ...item, title: item.title.trim() };
    if (!i.title || (i.url && !safe(i.url))) {
      say("Enter a title and use https:// for links.");
      return;
    }
    if (
      i.type === "Assignment" &&
      i.date &&
      i.assigned &&
      i.date < i.assigned
    ) {
      say("The due date must be on or after release.");
      return;
    }
    if (i.type === "Class" && (!i.time || !i.end || i.end <= i.time)) {
      say("Choose an end time after the start.");
      return;
    }
    if (isExam(i.type)) {
      i.prepMode = automaticReview(i) ? "auto" : "custom";
      if (i.prepMode === "auto") i.prep = reviewStart(i);
      if (!i.prep || i.prep > i.date) {
        say("Review must start by the exam date.");
        return;
      }
      if (i.status === "Reviewed") i.done = i.minutes;
      if (i.status === "Not started") i.history = {};
      i.done = Math.min(i.minutes, i.done);
      if (i.status !== "Completed")
        i.status =
          i.done >= i.minutes
            ? "Reviewed"
            : i.done
              ? "Reviewing"
              : "Not started";
    }
    if (i.id) replace(i);
    else {
      const list = [{ ...i, id: crypto.randomUUID() }];
      if (i.type === "Class" && repeat) {
        const group = crypto.randomUUID();
        list[0].group = group;
        for (let d = add(i.date, 7); d <= repeat; d = add(d, 7))
          list.push({
            ...i,
            id: crypto.randomUUID(),
            date: d,
            group,
            status: "Scheduled",
          });
      }
      save({ ...data, items: [...items, ...list] });
    }
    close();
    say(i.id ? "Changes saved" : i.type + " added to " + courses[i.c]);
  }
  const updateLog = (d: string, c: number, b: Study) =>
    save({ ...data, logs: { ...data.logs, [key(d, c)]: b } });
  function session(c: number, d: string, extra = 0) {
    setCourse(c);
    setSessionDate(d);
    const s = study(data, d, c);
    setBlock({ ...s, mins: s.mins + extra, time: s.time || slots(data, d)[c] });
    show("session");
  }
  function dialogs() {
    if (modal === "appearance") {
      const dismiss = () => {
        if (!appearance.saving) close();
      };
      return (
        <Dialog title="Edit profile" close={dismiss}>
          <ProfileEditor
            appearance={appearance}
            close={dismiss}
            done={() => {
              close();
              say("Profile saved");
            }}
          />
        </Dialog>
      );
    }
    if (modal === "item" && item)
      return (
        <Dialog title={item.id ? "Edit item" : "Add item"} close={close}>
          <ItemEditor
            data={data}
            i={item}
            edit={edit}
            notice={notice}
            say={say}
            close={close}
            submit={submit}
            today={today}
            initialDay={page === "daily" ? day : today}
            repeat={repeat}
            until={setRepeat}
            remove={() => show("delete")}
          />
        </Dialog>
      );
    if (modal === "events")
      return (
        <Dialog title="Upcoming dates" close={close}>
          <Upcoming
            upcoming={upcoming}
            courses={courses}
            today={today}
            open={open}
          />
          <div className="actions bottom">
            <Button kind="primary" onClick={() => create()}>
              <Plus size={17} />
              Add item
            </Button>
          </div>
        </Dialog>
      );
    if (modal === "delete" && item) {
      const remove = (series = false) => {
        save(
          removeItems(
            data,
            items
              .filter(
                (i) =>
                  i.id === item.id ||
                  (series && i.group === item.group && i.date >= item.date),
              )
              .map((i) => i.id),
          ),
        );
        close();
      };
      return (
        <Dialog title="Delete item?" close={() => show("item")}>
          <p>
            {item.title} will be removed from the planner. Logged study time is
            kept. Removed imported items will stay excluded from future
            automatic syncs.
          </p>
          <div className="actions">
            <Button kind="ghost" onClick={() => show("item")}>
              Cancel
            </Button>
            <Button kind="danger" onClick={() => remove()}>
              Delete
            </Button>
            {item.group && (
              <Button kind="danger" onClick={() => remove(true)}>
                Delete this and future classes
              </Button>
            )}
          </div>
        </Dialog>
      );
    }
    if (modal === "review" && item)
      return (
        <Dialog title="Log exam review" close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const s = study(data, today, item.c),
                done = item.done + minutes;
              save({
                ...data,
                items: items.map((i) =>
                  i.id === item.id
                    ? {
                        ...i,
                        done,
                        history: {
                          ...i.history,
                          [today]: (i.history?.[today] || 0) + minutes,
                        },
                        status: done >= i.minutes ? "Reviewed" : "Reviewing",
                      }
                    : i,
                ),
                logs: {
                  ...data.logs,
                  [key(today, item.c)]: {
                    ...s,
                    mins: s.mins + minutes,
                    reviewed: true,
                  },
                },
              });
              close();
              say("Review logged for today");
            }}
          >
            <p>
              {item.title} · {courses[item.c]}
            </p>
            <label>
              Minutes studied today
              <input
                type="number"
                value={minutes || ""}
                min="1"
                max={item.minutes - item.done}
                required
                onChange={(e) => setMinutes(+e.target.value)}
              />
            </label>
            <small>
              Also adds these minutes to today’s course session. To count time
              you’ve already logged, edit the exam’s review minutes instead.
            </small>
            {footer("Log review", close)}
          </form>
        </Dialog>
      );
    if (modal === "session")
      return (
        <Dialog title={courses[course]} close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateLog(sessionDate, course, {
                ...block,
                time:
                  block.time === slots(data, sessionDate)[course]
                    ? undefined
                    : block.time,
              });
              close();
              say("Session updated");
            }}
          >
            <p>{fmt(sessionDate, ds)}</p>
            <div className="pair">
              <label>
                Start time
                <input
                  type="time"
                  required
                  value={block.time}
                  onChange={(e) => setBlock({ ...block, time: e.target.value })}
                />
              </label>
              <label>
                Minutes studied
                <input
                  type="number"
                  min="0"
                  max="1440"
                  placeholder="0"
                  value={block.mins || ""}
                  onChange={(e) =>
                    setBlock({ ...block, mins: +e.target.value })
                  }
                />
              </label>
            </div>
            <label className="tick">
              <input
                type="checkbox"
                checked={block.reviewed}
                onChange={(e) =>
                  setBlock({ ...block, reviewed: e.target.checked })
                }
              />
              Material reviewed
            </label>
            <label>
              Study notes
              <textarea
                rows={4}
                value={block.notes}
                onChange={(e) => setBlock({ ...block, notes: e.target.value })}
              />
            </label>
            {footer("Save session", close)}
          </form>
        </Dialog>
      );
    if (modal === "settings")
      return (
        <Dialog title="Daily schedule" close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save({ ...data, times, customTimes: true });
              close();
              say("Daily schedule updated");
            }}
          >
            <p>
              Set fixed times every day or use automatic scheduling around your
              timetable. Times are in {zone}.
            </p>
            {courses.map((n, c) => (
              <label className="time-row" key={c}>
                <CourseIcon c={c} />
                {n}
                <input
                  type="time"
                  required
                  value={times[c]}
                  onChange={(e) =>
                    setTimes(
                      times.map((t, k) => (k === c ? e.target.value : t)),
                    )
                  }
                />
              </label>
            ))}
            <Button
              kind="ghost"
              onClick={() => {
                save({
                  ...data,
                  customTimes: false,
                  times: defaultTimes(courses.length, goal),
                });
                close();
                say("Scheduling around classes");
              }}
            >
              Fit around my classes
            </Button>
            {footer("Save schedule", close)}
          </form>
        </Dialog>
      );
    return null;
  }

  return {
    modal,
    show,
    open,
    removeItem,
    create,
    replace,
    settings,
    review,
    session,
    updateLog,
    dialog: dialogs(),
  };
}
