import { boundedJson } from "@/app/server/request-json";
import { identity, json, keep, load, secret, write } from "@/app/server/store";
import {
  ingestCompanion,
  type Receipt,
  type Report,
} from "@/app/sync/companion";

import {
  approveCompanion,
  needsReview,
  reviewCourses,
  semesterKey,
  stageCompanion,
} from "@/app/sync/companion-review";
import { excludedCourse } from "@/app/sync/exclusions";

export const dynamic = "force-dynamic";
type CompanionState = { devices: string[]; receipts: Receipt[] };
const key = (id: string) => "companion:" + id;
const deviceKey = (id: string) => "companion-devices:" + id;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function state(id: string): Promise<CompanionState> {
  const [devices, receipts] = await Promise.all([
    secret(deviceKey(id)),
    secret(key(id)),
  ]);
  return {
    devices: Array.isArray(devices) ? devices : [],
    receipts: Array.isArray(receipts) ? receipts : [],
  };
}

export async function GET(req: Request) {
  const me = await identity(req);
  if (!me) return json(null, 401);
  const [config, saved] = await Promise.all([load(me.id), state(me.id)]);
  return json({
    handle: me.handle,
    courses: [
      ...new Set([
        ...config.data.courses,
        ...(config.data.autoCourses &&
        config.data.companionDraft?.term === semesterKey(config.data)
          ? reviewCourses(config.data.companionDraft)
          : []),
      ]),
    ].filter(
      (c) =>
        !config.data.excluded?.includes(config.data.courses.indexOf(c)) &&
        !excludedCourse(config.data, c),
    ),
    discover: config.data.autoCourses === true,
    excludedCourses: [
      ...new Set([
        ...(config.data.blockedCourses || []),
        ...config.data.courses.filter((_, i) =>
          config.data.excluded?.includes(i),
        ),
      ]),
    ],
    reviewRequired: needsReview(config.data),
    start: config.data.start,
    finish: config.data.finish,
    zone: config.data.zone,
    devices: saved.devices.length,
    receipts: saved.receipts,
  });
}

export async function POST(req: Request) {
  const me = await identity(req);
  if (!me)
    return json({ message: "Sign into your paired Lock In account." }, 401);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return json(null, 415);
  const parsed = await boundedJson(req, 600000);
  if (!parsed.ok) return json(null, parsed.status);
  const body = parsed.value as {
    action?: string;
    device?: string;
    reports?: Report[];
    draftId?: string;
    omitCourses?: string[];
    omitItems?: string[];
  } | null;
  if (!body || typeof body !== "object") return json(null, 400);
  const saved = await state(me.id);
  if (body.action === "revoke") {
    await keep(deviceKey(me.id), []);
    return json({ ok: true });
  }
  if (body.action === "approve") {
    try {
      const previous = await load(me.id);
      if (previous.data.companionDraft?.id !== body.draftId)
        return json(
          { message: "The import preview changed. Review the latest scan." },
          409,
        );
      const result = approveCompanion(
        previous.data,
        body.draftId ?? "",
        body.omitCourses ?? [],
        body.omitItems ?? [],
      );
      if (!(await write(previous, result.data)))
        return json({ message: "Planner changed. Review and retry." }, 409);
      await keep(key(me.id), result.receipts);
      return json({ receipts: result.receipts });
    } catch {
      return json(
        {
          message:
            "Could not approve the preview. Review the latest scan and try again.",
        },
        400,
      );
    }
  }
  if (typeof body.device !== "string" || !uuid.test(body.device))
    return json(null, 400);
  if (body.action === "pair") {
    await keep(
      deviceKey(me.id),
      [...new Set([...saved.devices, body.device])].slice(-8),
    );
    return json({ ok: true });
  }
  if (body.action === "disconnect") {
    await keep(
      deviceKey(me.id),
      saved.devices.filter((x) => x !== body.device),
    );
    return json({ ok: true });
  }
  if (body.action !== "sync" || !saved.devices.includes(body.device))
    return json({ message: "Pair this browser with Lock In first." }, 403);
  if (!Array.isArray(body.reports)) return json(null, 400);
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!(await state(me.id)).devices.includes(body.device))
        return json({ message: "Pairing revoked." }, 403);
      const previous = await load(me.id);
      if (
        !previous.data.start ||
        !previous.data.finish ||
        (!previous.data.courses.length && !previous.data.autoCourses)
      )
        return json({ message: "Set up your semester first." }, 400);
      const review = needsReview(previous.data);
      const result = review
        ? stageCompanion(previous.data, body.reports)
        : ingestCompanion(previous.data, body.reports);
      if (!review && !previous.data.companionReviewed) {
        result.data = {
          ...result.data,
          companionReviewed: semesterKey(previous.data),
        };
        result.changed = true;
      }
      if (result.changed && !(await write(previous, result.data))) continue;
      // Don't recreate revoked pairing data if a user disconnected in the meantime.
      const current = await state(me.id);
      await keep(key(me.id), [
        ...result.receipts,
        ...current.receipts.filter(
          (r) => !result.receipts.some((x) => x.source === r.source),
        ),
      ]);
      return json({ receipts: result.receipts });
    }
    return json({ message: "Planner changed. Retry synchronization." }, 409);
  } catch {
    return json(
      {
        message:
          "Could not import these records. Check the semester and review outstanding date changes.",
      },
      400,
    );
  }
}
