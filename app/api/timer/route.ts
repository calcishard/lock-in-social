import { boundedJson } from "@/app/server/request-json";
import { todayISO } from "@/app/dates";
import { key, study } from "@/app/model";
import { elapsedAt, transition } from "@/app/planner/solo-timer";
import { identity, json, load, write } from "@/app/server/store";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const member = await identity(req);
  if (!member) return json(null, 401);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return json(null, 415);
  const parsed = await boundedJson(req, 2048);
  if (!parsed.ok) return json(null, parsed.status);
  const body = parsed.value as {
    action?: string;
    id?: string;
    course?: number;
    semesterId?: string;
    courseId?: string;
    day?: string;
  } | null;
  if (!body) return json(null, 400);
  const previous = await load(member.id);
  const data = previous.data;
  const now = Date.now();
  let solo = data.solo;
  let added = 0;
  const changed = () =>
    json(
      {
        message:
          "The study timer changed on another device. Refresh and try again.",
      },
      409,
    );
  switch (body.action) {
    case "start": {
      if (solo) return changed();
      const c = body.course;
      if (
        typeof c !== "number" ||
        !Number.isInteger(c) ||
        !data.courses[c] ||
        data.excluded?.includes(c) ||
        body.semesterId !== data.semesterId ||
        !body.courseId ||
        body.courseId !== data.courseIds?.[c] ||
        typeof body.day !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(body.day) ||
        !Number.isFinite(Date.parse(body.day)) ||
        new Date(body.day).toISOString().slice(0, 10) !== body.day ||
        body.day > todayISO(data.zone)
      )
        return json({ message: "Choose a valid study day and course." }, 400);
      solo = {
        id: crypto.randomUUID(),
        c,
        day: body.day,
        start: now,
        elapsed: 0,
      };
      break;
    }
    case "pause":
    case "resume":
      if (!solo || solo.id !== body.id) return changed();
      solo = transition(solo, body.action, now);
      break;
    case "finish": {
      if (!solo || solo.id !== body.id) return changed();
      const log = study(data, solo.day, solo.c);
      added = Math.min(
        1440 - log.mins,
        Math.floor(elapsedAt(solo, now) / 60000),
      );
      if (added > 0)
        data.logs[key(solo.day, solo.c)] = { ...log, mins: log.mins + added };
      solo = undefined;
      break;
    }
    default:
      return json(null, 400);
  }
  // CAS makes ending a session and crediting study minutes one atomic write.
  const result = await write(previous, data, undefined, {
    solo,
    handle: body.action === "start" ? member.handle : undefined,
  });
  return result ? json({ ...result, added, solo }) : changed();
}
