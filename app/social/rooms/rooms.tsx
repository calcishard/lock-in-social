import { duration } from "@/app/dates";
import type { Appearance } from "@/app/profile/appearance";
import { Desktop, Student } from "@/app/social/rooms/desk";
import { clockText, type MyChair } from "@/app/social/rooms/room-model";
import type { useStudyRoom } from "@/app/social/rooms/use-study-room";
import { type useFriends } from "@/app/social/use-friends";
import {
  Armchair,
  BookOpen,
  Check,
  ChevronDown,
  Heart,
  LockKeyhole,
  Maximize2,
  Medal,
  Minimize2,
  Pause,
  Play,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";

type Controller = ReturnType<typeof useStudyRoom>;
function useClock(room: Controller) {
  const [, tick] = useState(0);
  useEffect(() => {
    const i = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(i);
  }, []);
  return (room.state?.now || 0) + Math.max(0, Date.now() - room.at.current);
}
const msAt = (p: MyChair, now: number, base: number) =>
  p.ms + (p.running ? Math.max(0, Math.min(now, p.expires) - base) : 0);
export function ReturnToTable({
  room,
  open,
}: {
  room: Controller;
  open: () => void;
}) {
  const now = useClock(room),
    m = room.mine;
  if (!m) return null;
  return (
    <button className="returnTable" onClick={open}>
      <Armchair size={19} />
      Return to table
      <i className={m.running && now < m.expires ? "onAir" : "atRest"} />
      {clockText(msAt(m, now, room.state!.now))}
    </button>
  );
}

const arrangement = [
  [],
  ["south"],
  ["south", "north"],
  ["south", "nw", "ne"],
  ["south", "west", "north", "east"],
  ["south", "west", "nw", "ne", "east"],
  ["sw", "west", "nw", "ne", "east", "se"],
];
export function StudyRoom({
  room,
  social,
  courses,
  archived = [],
  appearance,
  solo,
  plannerReady,
  groups,
}: {
  room: Controller;
  social: ReturnType<typeof useFriends>;
  courses: string[];
  archived?: number[];
  appearance: Appearance;
  solo: boolean;
  plannerReady: boolean;
  groups: () => void;
}) {
  const [course, pick] = useState(() =>
      courses.findIndex((_, i) => !archived.includes(i)),
    ),
    [wide, expand] = useState(false);
  const now = useClock(room),
    s = room.state,
    m = s?.mine,
    receipt = room.receipt;
  useEffect(() => {
    if (!wide) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") expand(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [wide]);
  if (!s?.choices)
    return (
      <div className="card" role="status">
        {room.error || "Finding a seat…"}
        {room.error && (
          <button className="text" onClick={() => room.refresh()}>
            Retry
          </button>
        )}
      </div>
    );
  const running = m?.running && now < m.expires;
  const others = s.people.filter((p) => p.expires > now).slice(0, m ? 5 : 6);
  const slots = arrangement[Math.min(6, others.length + 1)];
  const seats = m ? [m, ...others] : others;
  const live = seats.filter((p) => p.running && p.expires > now).length;
  const free = others.length < 6;
  const selected = s.choices.find((r) => r.id === s.selected);
  return (
    <section
      className={"readingRoom" + (wide ? " immersive" : "")}
      aria-label="Study room"
    >
      <div className="roomTop">
        <div className="roomNames">
          <span className="studyTitle">
            <Armchair size={18} /> Study rooms
          </span>
          <div className="roomPicker">
            {m || s.choices.length < 2 ? (
              <strong>{selected?.title || "Room closed"}</strong>
            ) : (
              <>
                <select
                  aria-label="Choose a study room"
                  disabled={room.busy}
                  value={s.selected}
                  onChange={(e) => room.choose(e.target.value)}
                >
                  {s.choices.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title}
                    </option>
                  ))}
                </select>
                <ChevronDown size={18} />
              </>
            )}
          </div>
        </div>
        <span className="roomHeadcount">
          <Users size={16} />
          {live} studying
        </span>
        <button
          className="icon"
          aria-label={wide ? "Minimize room" : "Expand room"}
          onClick={() => expand(!wide)}
        >
          {wide ? <Minimize2 size={19} /> : <Maximize2 size={19} />}
        </button>
      </div>
      <div className="roomRoster">
        <strong>Study table</strong>
        {!seats.length && <p>No one is here yet.</p>}
        {seats.map((p) => (
          <div className="cut" key={p.handle}>
            <b>{p === m ? "You" : "@" + p.handle}</b>
            <span>
              {p.running && now < p.expires ? "Studying" : "Paused"} ·{" "}
              {clockText(
                p.ms +
                  (p.running
                    ? Math.max(0, Math.min(p.expires, now) - s.now)
                    : 0),
              )}
            </span>
          </div>
        ))}
      </div>
      <div className="roomStage">
        <div className="floorMat">
          <Desktop />
          {seats.map((person, i) => (
            <Student
              key={person.handle}
              slot={slots[i + (!m && free ? 1 : 0)]}
              person={person}
              now={now}
              base={s.now}
              self={person === m}
              appearance={
                person === m
                  ? appearance
                  : social.state?.friends.find(
                      (f) => f.handle === person.handle,
                    )?.appearance
              }
            />
          ))}
          {!m && free && (
            <button
              className={"emptySeat " + slots[0]}
              aria-label="Take a seat and start studying"
              disabled={
                room.busy ||
                solo ||
                !plannerReady ||
                course < 0 ||
                archived.includes(course)
              }
              onClick={() => room.refresh("join", course)}
            >
              <Armchair size={25} />
              <span>Take a seat</span>
            </button>
          )}
        </div>
      </div>
      {room.error && (
        <div className="roomError" role="alert">
          {room.error}
          <button className="text" onClick={() => room.refresh()}>
            Refresh
          </button>
        </div>
      )}
      <div className="roomFoot">
        {m ? (
          <>
            <div className="myCourse">
              <strong>
                {m.unbound ? "Older unbound session" : courses[m.course]}
              </strong>
              <small>
                {s.closed
                  ? "This room closed. Finish to save your time."
                  : running
                    ? "Studying now"
                    : m.expires <= now
                      ? "Paused while away"
                      : "On a break"}
              </small>
            </div>
            <div className="roomTools">
              <button
                className="ghost encourage"
                disabled={
                  room.busy || m.unbound || s.closed || now - m.cheer < 6500
                }
                title="Send encouragement to the table"
                aria-label="Send encouragement"
                onClick={() => room.refresh("cheer")}
              >
                <Heart
                  size={18}
                  fill={now - m.cheer < 6500 ? "currentColor" : "none"}
                />
              </button>
              {!s.closed && !m.unbound && (
                <button
                  className="ghost"
                  disabled={room.busy}
                  onClick={() => room.refresh(running ? "pause" : "resume")}
                >
                  {running ? (
                    <>
                      <Pause size={17} />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play size={17} />
                      Resume
                    </>
                  )}
                </button>
              )}
              <button
                className="primary"
                disabled={room.busy || !plannerReady || m.unbound}
                onClick={() => room.refresh("finish")}
              >
                <Check size={18} />
                Finish
              </button>
              <button
                className="ghost"
                disabled={room.busy}
                onClick={() => {
                  if (
                    confirm(
                      "Discard this unsaved study session? No minutes will be credited.",
                    )
                  )
                    void room.refresh("discard");
                }}
              >
                Discard session
              </button>
            </div>
          </>
        ) : solo ? (
          <p>Finish your solo timer before joining the table.</p>
        ) : !free ? (
          <p>All six seats are taken. Choose another table.</p>
        ) : (
          <>
            <label className="deskCourse">
              <BookOpen size={18} />
              <select
                aria-label="Course to study"
                onChange={(e) => pick(+e.target.value)}
                value={course}
              >
                {courses.map((c, i) =>
                  archived.includes(i) ? null : (
                    <option key={c} value={i}>
                      {c}
                    </option>
                  ),
                )}
              </select>
            </label>
            <button
              className="primary takeSeat"
              disabled={
                !plannerReady ||
                room.busy ||
                course < 0 ||
                archived.includes(course)
              }
              onClick={() => room.refresh("join", course)}
            >
              <Play size={16} />
              Join & study
            </button>
          </>
        )}
      </div>
      {!wide && (
        <div className="roomMeta">
          <span>
            <LockKeyhole size={14} />{" "}
            {s.selected.startsWith("g:")
              ? "Group members"
              : "People at this table"}{" "}
            see your timer. Your course stays private.
          </span>
          {!m && (
            <button className="text" onClick={groups}>
              Manage groups
            </button>
          )}
        </div>
      )}
      {receipt && (
        <div className="roomReceipt" role="status">
          <div>
            <strong>
              {courses[receipt.course]} · {clockText(receipt.ms)}
            </strong>
            <p>
              {receipt.added
                ? duration(receipt.added) +
                  " saved · " +
                  duration(receipt.total) +
                  " for the day"
                : receipt.ms < 60000
                  ? "Sessions under one minute aren’t logged."
                  : "Daily limit reached."}
            </p>
            {!!receipt.medals.length && (
              <span>
                <Medal size={16} />
                {receipt.medals.join(" · ")}
              </span>
            )}
          </div>
          <button className="ghost" onClick={room.clear}>
            Done
          </button>
        </div>
      )}
    </section>
  );
}
