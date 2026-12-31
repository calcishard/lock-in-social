import { todayISO } from "@/app/dates";
import { empty, type Data } from "@/app/model";
import {
  initializeContract,
  configSignature,
  stableCourseId,
} from "@/app/sync/companion-contract";
import { valid } from "@/app/planner/validation";
import { getAuthUser } from "@/app/server/auth";
import { milestones } from "@/app/social/achievements";
import { getDb } from "@/db";
import { members, privateState, semester, tableSessions } from "@/db/schema";
import { and, eq, notExists } from "drizzle-orm";

export type Member = typeof members.$inferSelect;
export function member(id: string) {
  return getDb().select().from(members).where(eq(members.id, id)).get();
}

// A tab may still contain another account's data after a sign-out. Bind
// every write to the handle that opened it. Image GETs have no custom header.
export async function identity(req: Request) {
  const id = (await getAuthUser())?.userId;
  if (!id) return null;
  const me = await member(id);
  const expected = req.headers.get("x-lock-account");
  if (
    !me ||
    (expected === null ? req.method !== "GET" : expected !== me.handle)
  )
    return null;
  return me;
}

export async function owner(req?: Request) {
  if (req) return (await identity(req))?.id ?? null;
  return (await getAuthUser())?.userId ?? null;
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

export async function readRevision(id: string) {
  const row = await getDb()
    .select({ revision: semester.revision })
    .from(semester)
    .where(eq(semester.owner, id))
    .get();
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
  if (row && (!data.semesterId || !data.syncConfigVersion)) {
    const migrated = initializeContract(data);
    const [saved] = await getDb()
      .update(semester)
      .set({ payload: JSON.stringify(migrated), revision: row.revision + 1 })
      .where(and(eq(semester.owner, id), eq(semester.revision, row.revision)))
      .returning({ revision: semester.revision });
    if (saved) return { data: migrated, revision: saved.revision, owner: id };
    if (retry) return load(id, false);
    throw Error("Planner changed during migration. Retry.");
  }
  return { data, revision: row?.revision ?? 0, owner: id };
}

// Only the planner and export need legacy location keys. Never put coordinates
// in the semester payload or a social response.
export async function loadPlanner(id: string) {
  const [{ data, revision }, places] = await Promise.all([
    load(id),
    secret("rooms:" + id),
  ]);
  const companionSources = Object.fromEntries(
    Object.entries(data.companionSources || {}).map(
      ([source, { scan, ...status }]) => [source, status],
    ),
  );
  return {
    data: { ...data, companionSources, rooms: Object.keys(places ?? {}) },
    revision,
  };
}

type Snapshot = Awaited<ReturnType<typeof load>>;

// The trusted snapshot supplies the owner, revision and protected values.
// The conditional UPDATE below is the concurrency guard, even across workers.
export async function write(
  previous: Snapshot,
  data: Data,
  table?: Data["tables"],
  options?: { solo: Data["solo"]; handle?: string; newCourseIds?: boolean },
) {
  const { owner: id, revision } = previous;
  if (!valid(data)) throw Error("Please check the planner details.");
  data.tables = table ?? previous.data.tables;
  data.solo = options ? options.solo : previous.data.solo;
  const reset = options?.newCourseIds;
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
    data.companionSources = {};
  }
  data.earned = previous.data.earned ?? {};
  data.earned = milestones(data, todayISO(data.zone)).awards;
  const payload = JSON.stringify({ ...data, rooms: undefined });
  if (new TextEncoder().encode(payload).length > 1900000)
    throw Error("Storage limit reached");
  const db = getDb(),
    values = { payload, revision: revision + 1 };
  const changed =
    revision === 0
      ? await db
          .insert(semester)
          .values({ ...values, owner: id })
          .onConflictDoNothing()
          .returning({ revision: semester.revision })
      : await db
          .update(semester)
          .set(values)
          .where(
            and(
              eq(semester.owner, id),
              eq(semester.revision, revision),
              options?.handle
                ? notExists(
                    db
                      .select({ handle: tableSessions.handle })
                      .from(tableSessions)
                      .where(eq(tableSessions.handle, options.handle)),
                  )
                : undefined,
            ),
          )
          .returning({ revision: semester.revision });
  return changed[0];
}
