import { readCalendar } from "@/app/academic-calendar/store";
import { reconcileAcademicCalendar } from "@/app/academic-calendar/integration";
import { todayISO } from "@/app/dates";
import { empty, type Data } from "@/app/model";
import {
  initializeContract,
  configSignature,
  stableCourseId,
  repairCourseIdentities,
} from "@/app/sync/companion-contract";
import { valid } from "@/app/planner/validation";
import { getAuthUser } from "@/app/server/auth";
import { summarize, summaryWrite } from "@/app/server/social-summary";
import { milestones } from "@/app/social/achievements";
import { getDb } from "@/db";
import { members, privateState, semester } from "@/db/schema";
import { eq, sql } from "drizzle-orm";

import { accountNamespace } from "@/app/server/account-namespace";
import { batch, query } from "@/db/sql";

export type Member = typeof members.$inferSelect;
export function member(id: string) {
  return getDb().select().from(members).where(eq(members.id, id)).get();
}

// A tab may still contain another account's data after a sign-out. Bind
// every write to the handle that opened it. Image GETs have no custom header.
export async function identity(req: Request) {
  const id = (await getAuthUser())?.userId;
  if (!id || (await accountFrozen(id))) return null;
  const me = await member(id);
  const expected = req.headers.get("x-lock-account");
  if (
    !me ||
    (req.headers.has("x-lock-namespace") &&
      req.headers.get("x-lock-namespace") !== accountNamespace(id)) ||
    (expected === null ? req.method !== "GET" : expected !== me.handle)
  )
    return null;
  return me;
}

export async function owner(req?: Request) {
  if (req) return (await identity(req))?.id ?? null;
  const id = (await getAuthUser())?.userId;
  return id && !(await accountFrozen(id)) ? id : null;
}

export async function accountFrozen(id: string) {
  return !!(await query(
    "SELECT owner FROM account_deletions WHERE owner=?",
    id,
  ).first());
}

export function json(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function secret(id: string) {
  const [r] = await getDb()
    .select()
    .from(privateState)
    .where(eq(privateState.id, id));
  return r ? JSON.parse(r.value) : null;
}

export async function keep(id: string, data: unknown) {
  const value = JSON.stringify(data);
  await getDb()
    .insert(privateState)
    .values({ id, value })
    .onConflictDoUpdate({ target: privateState.id, set: { value } });
}

export async function keepTerm(
  id: string,
  key: string,
  data: unknown,
  semesterId: string,
) {
  const result = await query(
    "INSERT INTO private_state(id,value) SELECT ?,? WHERE EXISTS(SELECT 1 FROM semester WHERE owner=? AND json_extract(payload,'$.semesterId')=?) AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE owner=?) ON CONFLICT(id) DO UPDATE SET value=excluded.value",
    key + ":" + id,
    JSON.stringify(data),
    id,
    semesterId,
    id,
  ).run();
  return !!result.changes;
}

export async function readRevision(id: string) {
  const row = await getDb()
    .select({
      revision: semester.revision,
      enabled: sql<number>`json_extract(${semester.payload}, '$.useAcademicCalendar')`,
    })
    .from(semester)
    .where(eq(semester.owner, id))
    .get();
  if (row?.enabled) {
    const changed = await query(
      `SELECT 1 FROM semester s JOIN academic_calendars a ON a.university='mcmaster'
      WHERE s.owner=? AND a.revision != COALESCE(json_extract(s.payload,'$.academicCalendar.revision'),0)
      AND EXISTS(SELECT 1 FROM json_each(a.payload) t WHERE json_extract(t.value,'$.key')=json_extract(s.payload,'$.portalTerm'))`,
      id,
    ).first();
    if (changed) return (await load(id)).revision;
  }
  return row?.revision ?? 0;
}

export async function load(
  id: string,
  retry = true,
): Promise<{ data: Data; revision: number; owner: string }> {
  const [row] = await getDb()
    .select()
    .from(semester)
    .where(eq(semester.owner, id));
  const data: Data = row ? JSON.parse(row.payload) : structuredClone(empty);
  if (row) {
    const initialized = initializeContract(data);
    const repaired = repairCourseIdentities(initialized);
    if (repaired.data !== data) {
      const migrated = repaired.data;
      const payload = JSON.stringify(migrated);
      const nextRevision = row.revision + 1;
      // Invalidate ambiguous legacy seat bindings in the very transaction
      // that preserves their planner history under distinct course IDs.
      const results = await batch([
        query(
          "UPDATE semester SET payload=?,revision=? WHERE owner=? AND revision=?",
          payload,
          nextRevision,
          id,
          row.revision,
        ),
        ...(repaired.ambiguous.length
          ? [
              query(
                `UPDATE table_sessions SET course_id=NULL
           WHERE handle IN (SELECT handle FROM members WHERE id=?)
           AND semester_id=? AND course_id IN (${repaired.ambiguous.map(() => "?").join(",")})
           AND changes()=1`,
                id,
                migrated.semesterId!,
                ...repaired.ambiguous,
              ),
            ]
          : []),
        summaryWrite(
          id,
          nextRevision,
          payload,
          summarize(migrated, new Date()),
        ),
      ]);
      if (results[0].rowsAffected)
        return { data: migrated, revision: nextRevision, owner: id };
      if (retry) return load(id, false);
      throw Error("Planner changed during migration. Retry.");
    }
  }
  const current = { data, revision: row?.revision ?? 0, owner: id };
  if (row && data.useAcademicCalendar) {
    const calendar = await readCalendar().catch(() => undefined);
    const next = reconcileAcademicCalendar(data, calendar);
    if (next !== data) {
      const updated = { ...data };
      const result = await write(current, updated, undefined, {
        solo: data.solo,
        calendarRefresh: true,
      });
      if (result)
        return { data: updated, revision: result.revision, owner: id };
      if (retry) return load(id, false);
      throw Error("Planner changed during calendar reconciliation. Retry.");
    }
  }
  return current;
}

// Only the planner and export need legacy location keys. Never put coordinates
// in the semester payload or a social response.
export async function loadPlanner(id: string) {
  const [{ data, revision }, places] = await Promise.all([
    load(id),
    secret("rooms:" + id),
  ]);
  const companionSources = Object.fromEntries(
    Object.entries(data.companionSources || {}).map(([source, status]) => [
      source,
      {
        ...status,
        scan: undefined,
        scanHistory: undefined,
        scanReservations: undefined,
      },
    ]),
  );
  return {
    data: {
      ...data,
      academicCalendarHeld: undefined,
      companionSources,
      rooms: Object.keys(places ?? {}),
    },
    revision,
  };
}

type Snapshot = Awaited<ReturnType<typeof load>>;

export type ResetScope = { semesterId: string; revision: number };
export function resetSemester(
  previous: Snapshot,
  data: Data,
  expected: ResetScope,
) {
  if (
    !expected.semesterId ||
    expected.semesterId !== previous.data.semesterId ||
    expected.revision !== previous.revision
  )
    return Promise.resolve(undefined);
  return write(previous, data, undefined, {
    solo: undefined,
    newCourseIds: true,
  });
}

// The trusted snapshot supplies the owner, revision and protected values.
// The conditional UPDATE below is the concurrency guard, even across workers.
export async function write(
  previous: Snapshot,
  data: Data,
  table?: Data["tables"],
  options?: {
    solo: Data["solo"];
    handle?: string;
    newCourseIds?: boolean;
    calendarRefresh?: boolean;
    device?: { id: string; token: string };
    finishSeat?: {
      handle: string;
      session: string;
      seen: number;
      courseId: string;
    };
  },
) {
  const { owner: id, revision } = previous;
  if (!valid(data)) throw Error("Please check the planner details.");
  data.tables = table ?? previous.data.tables;
  data.solo = options ? options.solo : previous.data.solo;
  const reset = options?.newCourseIds;
  // Server-controlled calendar snapshots and held records cannot be supplied
  // by a stale client or a fabricated planner payload.
  data.academicCalendar = reset ? undefined : previous.data.academicCalendar;
  data.academicCalendarHeld = reset
    ? undefined
    : previous.data.academicCalendarHeld;
  const calendar = data.useAcademicCalendar
    ? await readCalendar().catch(() => undefined)
    : undefined;
  if (
    data.useAcademicCalendar ||
    data.academicCalendar ||
    data.academicCalendarHeld
  ) {
    const next = reconcileAcademicCalendar(data, calendar);
    // If the global snapshot changed after this scope was loaded, do not accept
    // uploads or approvals under a stale effective calendar. A fresh load
    // will reconcile the calendar first and advance the planner/config revision.
    if (
      !reset &&
      !options?.calendarRefresh &&
      previous.data.useAcademicCalendar &&
      data.useAcademicCalendar &&
      previous.data.portalTerm === data.portalTerm &&
      JSON.stringify(next.academicCalendar?.dates) !==
        JSON.stringify(previous.data.academicCalendar?.dates)
    )
      return undefined;
    Object.assign(data, next);
    if (!valid(data)) throw Error("Please check the planner details.");
  }
  if (reset && previous.data.solo) return undefined;
  if (
    !reset &&
    previous.data.courses.some((code, i) => code !== data.courses[i])
  )
    throw Error(
      "Saved course codes cannot be changed. Archive the old course and add a new one.",
    );
  if (
    !reset &&
    (data.archivedCourses?.length || previous.data.archivedCourses?.length)
  ) {
    data.archivedCourses = [
      ...new Set([
        ...(previous.data.archivedCourses || []),
        ...(data.archivedCourses || []),
      ]),
    ];
    data.excluded = [
      ...new Set([...(data.excluded || []), ...data.archivedCourses]),
    ];
    data.blockedCourses = [
      ...new Set([
        ...(data.blockedCourses || []),
        ...data.archivedCourses.map((c) => data.courses[c]),
      ]),
    ];
  }
  if (reset || !previous.data.semesterId) {
    const initialized = initializeContract({
      ...data,
      semesterId: undefined,
      syncConfigVersion: undefined,
      courseIds: undefined,
    });
    Object.assign(data, initialized);
  } else {
    data.semesterId = previous.data.semesterId;
    data.companionReplayVersion = previous.data.companionReplayVersion;
    data.portalTerm = data.portalTerm || previous.data.portalTerm;
    data.courseIds = data.courses.map(
      (c, i) =>
        previous.data.courseIds?.[i] ||
        stableCourseId({ ...data, courseIds: undefined }, c),
    );
    data.syncConfigVersion =
      (previous.data.syncConfigVersion || 1) +
      (configSignature(data) !== configSignature(previous.data) ? 1 : 0);
  }
  // A server-produced new preview may carry forward an unselected source
  // after an approval changes discovery scope. A client settings save cannot
  // reauthorize an old preview by simply echoing it.
  if (
    data.companionDraft &&
    data.companionDraft.id !== previous.data.companionDraft?.id
  )
    data.companionDraft = {
      ...data.companionDraft,
      configVersion: data.syncConfigVersion,
    };
  if (
    previous.data.portalTerm &&
    data.portalTerm !== previous.data.portalTerm &&
    !reset
  ) {
    data.companionDraft = undefined;
    data.companionSources = Object.fromEntries(
      Object.entries(previous.data.companionSources || {}).map(
        ([source, state]) => [
          source,
          {
            approvedCourses: [],
            issuedGeneration: state.issuedGeneration,
            completedGeneration: state.completedGeneration,
          },
        ],
      ),
    );
  }
  data.earned = previous.data.earned ?? {};
  const now = new Date();
  const achieved = milestones(data, todayISO(data.zone, now));
  data.earned = achieved.awards;
  const payload = JSON.stringify({ ...data, rooms: undefined });
  if (new TextEncoder().encode(payload).length > 1900000)
    throw Error("Storage limit reached");
  // All guards, the backup, and any seat consumption share one write transaction.
  const guards = ["NOT EXISTS(SELECT 1 FROM account_deletions WHERE owner=?)"];
  const args: (string | number)[] = [id];
  // Couple the planner write to the global revision read above. This prevents
  // a calendar refresh completing between validation and the SQL commit.
  if (calendar?.revision) {
    guards.push(
      "EXISTS(SELECT 1 FROM academic_calendars WHERE university='mcmaster' AND revision=?)",
    );
    args.push(calendar.revision);
  }
  if (reset) {
    guards.push(
      "EXISTS(SELECT 1 FROM semester WHERE owner=? AND json_extract(payload,'$.semesterId')=?)",
    );
    args.push(id, previous.data.semesterId || "");
    guards.push(
      "NOT EXISTS(SELECT 1 FROM table_sessions t JOIN members m ON m.handle=t.handle WHERE m.id=?)",
    );
    args.push(id);
  }
  if (options?.handle) {
    guards.push("NOT EXISTS(SELECT 1 FROM table_sessions WHERE handle=?)");
    args.push(options.handle);
  }
  if (options?.device) {
    guards.push(
      "EXISTS(SELECT 1 FROM companion_devices WHERE owner=? AND device=? AND token=? AND expires>? AND semester_id=?)",
    );
    args.push(
      id,
      options.device.id,
      options.device.token,
      Date.now(),
      previous.data.semesterId || "",
    );
  }
  const seat = options?.finishSeat;
  if (seat) {
    guards.push(
      "EXISTS(SELECT 1 FROM table_sessions t JOIN members m ON m.handle=t.handle WHERE t.handle=? AND t.session=? AND t.seen=? AND t.semester_id=? AND t.course_id=? AND m.id=?)",
    );
    args.push(
      seat.handle,
      seat.session,
      seat.seen,
      previous.data.semesterId || "",
      seat.courseId,
      id,
    );
  }
  const guard = guards.join(" AND ");
  const commands: ReturnType<typeof query>[] = [];
  if (reset && revision > 0) {
    commands.push(
      query(
        `INSERT INTO private_state(id,value) SELECT ?,? WHERE EXISTS(SELECT 1 FROM semester WHERE owner=? AND revision=?) AND ${guard} ON CONFLICT(id) DO UPDATE SET value=excluded.value`,
        "semester-backup:" + id,
        JSON.stringify({ revision, data: previous.data }),
        id,
        revision,
        ...args,
      ),
    );
  }
  const index = commands.length;
  commands.push(
    revision === 0
      ? query(
          `INSERT INTO semester(owner,payload,revision) SELECT ?,?,1 WHERE ${guard} ON CONFLICT(owner) DO NOTHING`,
          id,
          payload,
          ...args,
        )
      : query(
          `UPDATE semester SET payload=?,revision=? WHERE owner=? AND revision=? AND ${guard}`,
          payload,
          revision + 1,
          id,
          revision,
          ...args,
        ),
  );
  // changes() refers to the immediately preceding statement, so use a unique
  // successful reset/finish payload for every dependent cleanup.
  if (reset) {
    commands.push(
      query(
        "DELETE FROM private_state WHERE id IN (?,?,?,?,?) AND EXISTS(SELECT 1 FROM semester WHERE owner=? AND revision=? AND payload=?)",
        ...["feeds", "rooms", "health", "childsmath", "companion"].map(
          (k) => k + ":" + id,
        ),
        id,
        revision + 1,
        payload,
      ),
    );
  }
  if (seat)
    commands.push(
      query(
        "DELETE FROM table_sessions WHERE handle=? AND session=? AND changes()=1",
        seat.handle,
        seat.session,
      ),
    );
  commands.push(
    summaryWrite(id, revision + 1, payload, summarize(data, now, achieved)),
  );
  const result = await batch(commands);
  return result[index].rowsAffected === 1
    ? { revision: revision + 1 }
    : undefined;
}
