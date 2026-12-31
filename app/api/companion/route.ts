import { boundedJson } from "@/app/server/request-json";
import { identity, json, keep, load, secret, write } from "@/app/server/store";
import { type Report } from "@/app/sync/companion";

import {
  approveCompanion,
  needsReview,
  reviewCourses,
  semesterKey,
} from "@/app/sync/companion-review";
import {
  assertScope,
  portalStart,
  protocol,
} from "@/app/sync/companion-contract";
import {
  acceptBatch,
  discardScan,
  type Batch,
} from "@/app/sync/companion-batches";
import { excludedCourse } from "@/app/sync/exclusions";

export const dynamic = "force-dynamic";
type CompanionState = { devices: string[] };
const deviceKey = (id: string) => "companion-devices:" + id;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function state(id: string): Promise<CompanionState> {
  const devices = await secret(deviceKey(id));
  return {
    devices: Array.isArray(devices) ? devices : [],
  };
}

export async function GET(req: Request) {
  const me = await identity(req);
  if (!me) return json(null, 401);
  const [config, saved] = await Promise.all([load(me.id), state(me.id)]);
  const device = new URL(req.url).searchParams.get("device");
  if (device && !saved.devices.includes(device))
    return json({ message: "Pairing revoked." }, 403);
  return json({
    protocol,
    semesterId: config.data.semesterId,
    syncConfigVersion: config.data.syncConfigVersion,
    portalTerm: config.data.portalTerm,
    nonTeachingDates: config.data.nonTeachingDates || [],
    portalStart: portalStart(config.data),
    sources: Object.fromEntries(
      Object.entries(config.data.companionSources || {}).map(
        ([source, { scan, ...status }]) => [source, status],
      ),
    ),
    handle: me.handle,
    courses: [
      ...new Set([
        ...config.data.courses,
        ...(config.data.autoCourses &&
        config.data.companionDraft?.term === semesterKey(config.data) &&
        config.data.companionDraft.configVersion ===
          config.data.syncConfigVersion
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
    receipts: Object.values(config.data.companionSources || {}).flatMap((s) =>
      s.lastReceipt ? [s.lastReceipt] : [],
    ),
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
    protocol?: number;
    batch?: Batch;
    semesterId?: string;
    syncConfigVersion?: number;
    selectedSources?: Report["source"][];
    includeZero?: string[];
    draftId?: string;
    source?: Report["source"];
    scanId?: string;
    omitCourses?: string[];
    omitItems?: string[];
  } | null;
  if (!body || typeof body !== "object") return json(null, 400);
  const saved = await state(me.id);
  if (body.action === "revoke") {
    await keep(deviceKey(me.id), []);
    return json({ ok: true });
  }
  if (body.action === "discard_scan") {
    try {
      const previous = await load(me.id);
      if (
        !body.source ||
        !body.scanId ||
        !body.semesterId ||
        !body.syncConfigVersion
      )
        return json(null, 400);
      const next = discardScan(
        previous.data,
        {
          semesterId: body.semesterId,
          syncConfigVersion: body.syncConfigVersion,
        },
        body.source,
        body.scanId,
      );
      if (!(await write(previous, next)))
        return json({ message: "Planner changed. Retry." }, 409);
      return json({ ok: true });
    } catch (e) {
      return json(
        { message: e instanceof Error ? e.message : "Could not discard scan." },
        409,
      );
    }
  }
  if (body.action === "approve") {
    try {
      const previous = await load(me.id);
      assertScope(previous.data, body);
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
        body.selectedSources,
        body.includeZero,
      );
      if (!(await write(previous, result.data)))
        return json({ message: "Planner changed. Review and retry." }, 409);

      return json({ receipts: result.receipts });
    } catch (e) {
      const message =
        e instanceof Error ? e.message : "Could not approve preview.";
      return json({ message }, /changed/i.test(message) ? 409 : 400);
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
  if (body.protocol !== protocol || !body.batch)
    return json({ message: "Update Lock In Companion before syncing." }, 426);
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
      const accepted = acceptBatch(previous.data, body.device, body.batch);
      const result = { ...accepted, receipts: [accepted.receipt] };
      if (result.changed && !(await write(previous, result.data))) continue;
      // Don't recreate revoked pairing data if a user disconnected in the meantime.

      return json({
        receipts: result.receipts,
        semesterId: result.data.semesterId,
        syncConfigVersion: result.data.syncConfigVersion,
      });
    }
    return json({ message: "Planner changed. Retry synchronization." }, 409);
  } catch (e) {
    const message =
      e instanceof Error ? e.message : "Could not import records.";
    return json(
      { message },
      /changed|sequence|previous scan|scan discarded/i.test(message)
        ? 409
        : /limit/i.test(message)
          ? 413
          : 400,
    );
  }
}
