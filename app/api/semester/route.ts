import { boundedJson } from "@/app/server/request-json";
import { empty, type Data } from "@/app/model";
import { applyDelta, type PlannerDelta } from "@/app/planner/delta";
import { locKey } from "@/app/planner/location";
import { valid } from "@/app/planner/validation";
import { after } from "next/server";
import { deferPush } from "@/app/server/push";
import {
  json,
  load,
  loadPlanner,
  owner,
  readRevision,
  resetSemester,
  write,
} from "@/app/server/store";
import { medals } from "@/app/social/achievements";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const id = await owner(req);
  if (!id) return json(null, 401);
  if (new URL(req.url).searchParams.has("revisionOnly"))
    return json({ revision: await readRevision(id) });
  return json(await loadPlanner(id));
}

export async function PUT(req: Request) {
  const id = await owner(req);
  if (!id) return json(null, 401);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return json(null, 415);
  const parsed = await boundedJson(req, 2000000);
  if (!parsed.ok) return json(null, parsed.status);
  const body = parsed.value as {
    data?: Data;
    patch?: PlannerDelta;
    revision: number;
  } | null;
  if (!body) return json(null, 400);
  const { revision } = body;
  if (!Number.isSafeInteger(revision) || revision < 0) return json(null, 400);
  const old = await load(id);
  if (old.revision !== revision) return json({ revision: old.revision }, 409);
  const data = body.patch ? applyDelta(old.data, body.patch) : body.data;
  if (!data || !valid(data)) return json(null, 400);
  data.companionDraft = old.data.companionDraft;
  data.companionSources = old.data.companionSources;
  data.semesterId = old.data.semesterId;
  data.syncConfigVersion = old.data.syncConfigVersion;
  data.companionReplayVersion = old.data.companionReplayVersion;
  data.companionReviewed = old.data.companionReviewed;
  // Course rows are append-only, so stable IDs and existing logs remain meaningful.
  if (data.courses.length < old.data.courses.length) return json(null, 400);
  const byId = new Map(old.data.items.map((i) => [i.id, i]));
  const incomingIds = new Set(data.items.map((i) => i.id));
  if (
    old.data.items.some(
      (i) =>
        i.type === "Class" && i.status === "Attended" && !incomingIds.has(i.id),
    )
  )
    return json(null, 403);
  for (const i of data.items) {
    const saved = byId.get(i.id);
    i.providerRecordId = saved?.providerRecordId;
    i.calendarException =
      saved?.calendarException ||
      (saved?.schedulePattern &&
        saved.type === "Class" &&
        ["date", "time", "end", "room", "title"].some(
          (key) =>
            i[key as keyof typeof i] !== saved[key as keyof typeof saved],
        )) ||
      undefined;
    i.providerConfidence = saved?.providerConfidence;
    i.providerAliases = saved?.providerAliases;
    if (
      saved?.type === "Class" &&
      saved.status === "Attended" &&
      (i.type !== "Class" || i.status !== "Attended")
    )
      return json(null, 403);
    if (i.type === "Class") {
      if (
        i.status === "Attended" &&
        (!saved ||
          saved.status !== "Attended" ||
          locKey(saved) !== locKey(i) ||
          saved.date !== i.date ||
          saved.time !== i.time ||
          saved.end !== i.end)
      )
        return json(null, 403);
      i.checkedAt = saved?.checkedAt;
    }
  }
  const submittedItems = data.items;
  let result: Awaited<ReturnType<typeof write>>;
  try {
    result = await write(old, data);
  } catch (error) {
    if (error instanceof Error && error.message === "Storage limit reached")
      return json({ message: "Planner storage limit reached." }, 413);
    if (error instanceof Error && /course code/i.test(error.message))
      return json({ message: error.message }, 409);
    throw error;
  }
  if (result) {
    const names = medals
      .filter(([key]) => data.earned?.[key] && !old.data.earned?.[key])
      .map((m) => m[1]);
    if (names.length)
      deferPush(id, "Medal earned · " + names.join(" · "), after);
  }
  return result
    ? json({
        ...result,
        earned: data.earned,
        tables: data.tables,
        solo: data.solo,
        courseIds: data.courseIds,
        semesterId: data.semesterId,
        syncConfigVersion: data.syncConfigVersion,
        portalTerm: data.portalTerm,
        academicCalendar: data.academicCalendar ?? null,
        calendarItems: data.items !== submittedItems ? data.items : undefined,
      })
    : json(null, 409);
}

// Reset is separate from ordinary append-only edits. Only the authenticated
// account can request it; keep one private, exportable snapshot for recovery.
export async function POST(req: Request) {
  const id = await owner(req);
  if (!id) return json(null, 401);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return json(null, 415);
  const parsed = await boundedJson(req, 10000);
  if (!parsed.ok) return json(null, parsed.status);
  const body = parsed.value as {
    action?: string;
    confirm?: string;
    term?: string;
    portalTerm?: string;
    useAcademicCalendar?: boolean;
    start?: string;
    finish?: string;
    zone?: string;
    school?: string;
    semesterId?: string;
    revision?: number;
  } | null;
  if (
    !body ||
    body.action !== "reset" ||
    body.confirm !== "RESET" ||
    typeof body.semesterId !== "string" ||
    !body.semesterId ||
    typeof body.revision !== "number" ||
    !Number.isSafeInteger(body.revision) ||
    body.revision < 1
  )
    return json(null, 400);
  const old = await load(id);
  if (old.data.solo)
    return json({ message: "Finish your study timer first." }, 409);
  const next: Data = {
    ...structuredClone(empty),
    term: body.term ?? "",
    portalTerm: body.portalTerm,
    useAcademicCalendar: body.useAcademicCalendar,
    start: body.start ?? "",
    finish: body.finish ?? "",
    zone: body.zone ?? old.data.zone,
    school: body.school ?? old.data.school,
    goal: old.data.goal,
    autoCourses: true,
  };
  if (!valid(next))
    return json(
      { message: "Choose valid semester dates and a term name." },
      400,
    );
  const result = await resetSemester(old, next, {
    semesterId: body.semesterId,
    revision: body.revision,
  });
  return result
    ? json({ revision: result.revision })
    : json(
        {
          message:
            "Planner changed or a study session is active. Finish or discard it before resetting.",
        },
        409,
      );
}
