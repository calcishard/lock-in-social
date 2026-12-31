import { courseKey } from "@/app/sync/exclusions";
import type { Data } from "@/app/model";
import { studyCourseEligible } from "@/app/planner/solo-timer";
import { todayISO } from "@/app/dates";
import { key, study } from "@/app/model";
import { load, write } from "@/app/server/store";
import { medals } from "@/app/social/achievements";
import { grace } from "@/app/social/rooms/room-model";
import { query } from "@/db/sql";
import type { tableSessions } from "@/db/schema";

export type Seat = Omit<
  typeof tableSessions.$inferSelect,
  "semesterId" | "courseId"
> & {
  semester_id: string | null;
  course_id: string | null;
  resolved_course?: number | null;
};
type Snapshot = Awaited<ReturnType<typeof load>>;

function resolveCourse(data: Data, id: string | null | undefined) {
  if (!id) return -1;
  const matches = (data.courseIds || []).flatMap((value, i) =>
    value === id ? [i] : [],
  );
  if (matches.length !== 1) return -1;
  const c = matches[0],
    code = data.courses[c];
  return code &&
    data.courses.filter((value) => courseKey(value) === courseKey(code))
      .length === 1
    ? c
    : -1;
}

export function elapsed(s: Seat, now: number) {
  return (
    s.elapsed +
    (s.started ? Math.max(0, Math.min(now, s.seen + grace) - s.started) : 0)
  );
}

export async function startRoomSeat(
  snapshot: Snapshot,
  handle: string,
  room: string,
  course: number,
  now: number,
) {
  const { data, owner, revision } = snapshot;
  const semesterId = data.semesterId,
    courseId = data.courseIds?.[course];
  if (
    !semesterId ||
    !courseId ||
    resolveCourse(data, courseId) !== course ||
    data.solo ||
    !studyCourseEligible(data, course)
  )
    return false;
  // The revision guard and seat insert serialize against any reset or solo start.
  const result = await query(
    `INSERT OR IGNORE INTO table_sessions(handle,session,room,course,day,started,elapsed,seen,semester_id,course_id)
    SELECT ?,?,?,?,?,?,0,?,?,? WHERE (SELECT COUNT(*) FROM table_sessions WHERE room=? AND seen>?)<6
    AND EXISTS(SELECT 1 FROM members WHERE id=? AND handle=?)
    AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE owner=?)
    AND EXISTS(SELECT 1 FROM semester WHERE owner=? AND revision=? AND json_extract(payload,'$.semesterId')=? AND json_extract(payload,'$.solo') IS NULL)
    AND (
      ?='f:'||?
      OR (substr(?,1,2)='g:' AND EXISTS(
        SELECT 1 FROM study_groups g JOIN group_seats s ON s.team=g.id
        WHERE g.id=substr(?,3) AND s.handle=? AND s.status='joined'))
      OR (substr(?,1,2)='f:' AND EXISTS(
        SELECT 1 FROM members h JOIN edges e
        ON e.a=min(h.handle,?) AND e.b=max(h.handle,?) AND e.state='accepted'
        JOIN table_sessions t ON t.handle=h.handle AND t.room='f:'||h.handle
        WHERE h.handle=substr(?,3) AND t.seen>?
        AND NOT EXISTS(SELECT 1 FROM account_deletions d WHERE d.owner=h.id)))
    )`,
    handle,
    crypto.randomUUID(),
    room,
    course,
    todayISO(data.zone),
    now,
    now,
    semesterId,
    courseId,
    room,
    now - grace,
    owner,
    handle,
    owner,
    owner,
    revision,
    semesterId,
    room,
    handle,
    room,
    room,
    handle,
    room,
    handle,
    handle,
    room,
    now - grace,
  ).run();
  return !!result.changes;
}

export async function finishRoomSeat(owner: string, seat: Seat, now: number) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const snapshot = await load(owner);
    const { data } = snapshot;
    const course = resolveCourse(data, seat.course_id);
    if (
      !seat.semester_id ||
      data.semesterId !== seat.semester_id ||
      course < 0 ||
      data.tables?.last === seat.session
    )
      return undefined;
    const ms = elapsed(seat, now),
      prior = study(data, seat.day, course);
    const added = Math.min(1440 - prior.mins, Math.floor(ms / 60000)),
      total = prior.mins + added;
    const old = { ...data.earned };
    if (added) data.logs[key(seat.day, course)] = { ...prior, mins: total };
    const tables = {
      last: seat.session,
      best: Math.max(data.tables?.best || 0, Math.floor(seat.shared / 60000)),
      visits: (data.tables?.visits || 0) + (ms >= 1500000 ? 1 : 0),
    };
    const saved = await write(snapshot, data, tables, {
      solo: data.solo,
      finishSeat: {
        handle: seat.handle,
        session: seat.session,
        seen: seat.seen,
        courseId: seat.course_id!,
      },
    });
    if (saved)
      return {
        ms,
        added,
        total,
        day: seat.day,
        course,
        medals: medals
          .filter(([k]) => data.earned?.[k] && !old[k])
          .map((m) => m[1]),
      };
  }
  return undefined;
}
