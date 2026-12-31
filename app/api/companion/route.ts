import { effectiveNonTeachingDates } from "@/app/academic-calendar/integration";
import { query } from "@/db/sql";
import { getAuthUser } from "@/app/server/auth";
import { boundedJson } from "@/app/server/request-json";
import { accountFrozen, identity, json, load, write } from "@/app/server/store";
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
  reserveScan,
  type Batch,
} from "@/app/sync/companion-batches";
import { excludedCourse } from "@/app/sync/exclusions";
import {
  companionRelease,
  compatibleCompanion,
} from "@/app/server/companion-release";

export const dynamic = "force-dynamic";
import {
  authorizedScan,
  deviceCount,
  disconnectDevice,
  pairDevice,
  pairedDevice,
  revokeDevices,
  scanContext,
} from "@/app/server/companion-devices";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const revoked = () =>
  json({ message: "Pairing revoked.", code: "PAIRING_REVOKED" }, 403);

const upgrade = () =>
  json(
    {
      code: "COMPANION_INCOMPATIBLE",
      message: "Update Lock In Companion or verify the deployment origin.",
    },
    426,
  );

export async function GET(req: Request) {
  const me = await identity(req);
  if (!me) {
    const id = (await getAuthUser())?.userId;
    if (
      id &&
      new URL(req.url).searchParams.has("device") &&
      (await accountFrozen(id))
    )
      return revoked();
    return json(null, 401);
  }
  const params = new URL(req.url).searchParams;
  const paired = params.get("device");
  // A normal website status read is not an extension handshake.
  if (
    (paired || params.has("contract") || params.has("origin")) &&
    !compatibleCompanion(req.url, {
      contract: params.get("contract"),
      origin: params.get("origin"),
    })
  )
    return upgrade();
  if (paired && params.has("authorize")) {
    const scope = await query(
      "SELECT json_extract(payload,'$.semesterId') AS semesterId,json_extract(payload,'$.syncConfigVersion') AS syncConfigVersion FROM semester WHERE owner=?",
      me.id,
    ).first<{ semesterId: string; syncConfigVersion: number }>();
    if (!(await pairedDevice(me.id, paired))) return revoked();
    if (!scope?.semesterId)
      return json({ message: "Set up your semester first." }, 409);
    const context = await scanContext(me.id, paired, scope.semesterId);
    if (!context)
      return (await pairedDevice(me.id, paired))
        ? json({ message: "semester changed." }, 409)
        : revoked();
    const source = params.get("source") as Report["source"] | null;
    const scanId = params.get("scanId");
    let scanGeneration: number | undefined;
    if (source || scanId) {
      if (
        !source ||
        !scanId ||
        !uuid.test(scanId) ||
        !["Avenue", "Mosaic", "ChildsMath"].includes(source)
      )
        return json({ message: "Invalid scan authorization." }, 400);
      for (let attempt = 0; attempt < 2; attempt++) {
        const previous = await load(me.id);
        if (
          previous.data.semesterId !== scope.semesterId ||
          previous.data.syncConfigVersion !== scope.syncConfigVersion
        )
          return json({ message: "sync configuration changed" }, 409);
        try {
          const reserved = reserveScan(previous.data, paired, source, scanId);
          if (
            !reserved.changed ||
            (await write(previous, reserved.data, undefined, {
              solo: previous.data.solo,
              device: { id: paired, token: context.token },
            }))
          ) {
            scanGeneration = reserved.scanGeneration;
            break;
          }
        } catch (e) {
          const message =
            e instanceof Error ? e.message : "Could not authorize scan.";
          return json({ message }, /superseded/i.test(message) ? 409 : 503);
        }
      }
      if (scanGeneration === undefined)
        return json({ message: "Planner changed. Retry authorization." }, 409);
      if (!(await pairedDevice(me.id, paired))) return revoked();
    }
    return json({
      handle: me.handle,
      ...companionRelease(),
      ...scope,
      scanToken: context.token,
      scanExpires: context.expires,
      scanGeneration,
    });
  }
  const config = await load(me.id);
  const device = new URL(req.url).searchParams.get("device");
  const context = device
    ? await scanContext(me.id, device, config.data.semesterId || "")
    : null;
  if (device && !context)
    return (await pairedDevice(me.id, device))
      ? json(
          { message: "semester changed; refresh paired configuration." },
          409,
        )
      : revoked();
  return json({
    protocol,
    ...companionRelease(),
    scanToken: context?.token,
    scanExpires: context?.expires,
    semesterId: config.data.semesterId,
    syncConfigVersion: config.data.syncConfigVersion,
    portalTerm: config.data.portalTerm,
    nonTeachingDates: effectiveNonTeachingDates(config.data),
    portalStart: portalStart(config.data),
    sources: Object.fromEntries(
      Object.entries(config.data.companionSources || {}).map(
        ([source, status]) => [
          source,
          {
            ...status,
            scan: undefined,
            scanHistory: undefined,
            scanReservations: undefined,
          },
        ],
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
    devices: await deviceCount(me.id),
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
    scanToken?: string;
    reports?: Report[];
    protocol?: number;
    contract?: string;
    origin?: string;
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
  if (body.action === "revoke") {
    await revokeDevices(me.id);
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
  if (
    ["pair", "sync"].includes(body.action || "") &&
    !compatibleCompanion(req.url, body)
  )
    return upgrade();
  if (body.action === "pair") {
    return (await pairDevice(me.id, body.device))
      ? json({ ok: true, ...companionRelease() })
      : revoked();
  }
  if (body.action === "disconnect") {
    await disconnectDevice(me.id, body.device);
    return json({ ok: true });
  }
  if (body.action !== "sync") return json(null, 400);
  if (!(await pairedDevice(me.id, body.device))) return revoked();
  if (body.protocol !== protocol || !body.batch)
    return json({ message: "Update Lock In Companion before syncing." }, 426);
  if (
    !Number.isSafeInteger(body.batch.scanGeneration) ||
    body.batch.scanGeneration! <= 0
  )
    return json(
      {
        message:
          "Scan generation required. Update Lock In Companion and start a new scan.",
      },
      400,
    );
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!(await pairedDevice(me.id, body.device))) return revoked();
      const previous = await load(me.id);
      if (
        !previous.data.start ||
        !previous.data.finish ||
        (!previous.data.courses.length && !previous.data.autoCourses)
      )
        return json({ message: "Set up your semester first." }, 400);
      if (
        !body.scanToken ||
        !(await authorizedScan(
          me.id,
          body.device,
          body.scanToken,
          previous.data.semesterId || "",
        ))
      )
        return json(
          { message: "Scan authorization expired or semester changed. Retry." },
          409,
        );
      const accepted = acceptBatch(previous.data, body.device, body.batch);
      const result = { ...accepted, receipts: [accepted.receipt] };
      if (
        result.changed &&
        !(await write(previous, result.data, undefined, {
          solo: previous.data.solo,
          device: { id: body.device, token: body.scanToken },
        }))
      )
        continue;
      if (!(await pairedDevice(me.id, body.device))) return revoked();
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
    if (
      /changed|sequence|previous scan|scan discarded|scan superseded/i.test(
        message,
      )
    )
      return json({ message }, 409);
    if (/limit reached/i.test(message)) return json({ message }, 413);
    if (
      /^(Invalid batch|Invalid report|Invalid coverage|Batch replay mismatch|Scan metadata changed|Incomplete batch counts|Please check the planner details|Resolve outstanding date changes)/i.test(
        message,
      )
    )
      return json({ message }, 400);
    return json(
      {
        message:
          "Planner storage temporarily unavailable. Retry synchronization.",
      },
      503,
    );
  }
}
