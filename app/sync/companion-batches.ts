import { portalRecord } from "@/extension/record-contract";
import { createHash } from "node:crypto";
import type { Data } from "@/app/model";
import {
  assertScope,
  sourceState,
  type Coverage,
  type Scope,
} from "./companion-contract";
import {
  stableLink,
  validateReports,
  type Report,
  type Receipt,
} from "./companion";
import { applyCompanionReport } from "./companion-review";

export type Batch = Scope &
  Report & {
    scanId: string;
    scanGeneration?: number;
    sequence: number;
    final: boolean;
    coverage: Coverage;
  };
export const MAX_BATCH_BYTES = 450000;
const bytes = (v: unknown) =>
  new TextEncoder().encode(JSON.stringify(v)).length;
// Reserve before collecting, under the same snapshot CAS as report uploads.
export function reserveScan(
  data: Data,
  device: string,
  source: Report["source"],
  scanId: string,
) {
  if (
    !["Avenue", "Mosaic", "ChildsMath"].includes(source) ||
    !/^[a-f0-9-]{36}$/i.test(scanId) ||
    !data.semesterId ||
    !data.syncConfigVersion
  )
    throw Error("Invalid scan authorization");
  const state = sourceState(data, source);
  const existing = state.scanReservations?.find((r) => r.id === scanId);
  if (existing) {
    if (
      existing.device !== device ||
      existing.version !== data.syncConfigVersion
    )
      throw Error("scan superseded");
    return { data, scanGeneration: existing.generation, changed: false };
  }
  if (state.scan?.id === scanId || state.scanHistory?.ids.includes(scanId))
    throw Error("scan superseded");
  const scanGeneration = (state.issuedGeneration || 0) + 1;
  if (!Number.isSafeInteger(scanGeneration))
    throw Error("Scan generation limit reached");
  return {
    scanGeneration,
    changed: true,
    data: {
      ...data,
      companionSources: {
        ...data.companionSources,
        [source]: {
          ...state,
          issuedGeneration: scanGeneration,
          // Outstanding reservations are bounded; expired ones fail closed.
          scanReservations: [
            ...(state.scanReservations || []),
            {
              id: scanId,
              device,
              version: data.syncConfigVersion,
              generation: scanGeneration,
            },
          ].slice(-32),
        },
      },
    },
  };
}

export function acceptBatch(data: Data, device: string, batch: Batch) {
  // Check semester even for replay; a committed final receipt can advance the
  // config version, but only its exact previously accepted payload may replay.
  if (data.semesterId !== batch.semesterId) throw Error("semester changed");
  if (
    typeof batch.scanId !== "string" ||
    !/^[a-f0-9-]{36}$/i.test(batch.scanId) ||
    !Number.isSafeInteger(batch.sequence) ||
    batch.sequence < 0 ||
    batch.sequence >= 100 ||
    typeof batch.final !== "boolean" ||
    bytes(batch) > MAX_BATCH_BYTES
  )
    throw Error("Invalid batch");
  const { source, outcome, items, courses, coverage } = batch;
  validateReports([{ source, outcome, items, courses }]);
  if (
    !coverage ||
    typeof coverage.complete !== "boolean" ||
    !Array.isArray(coverage.reasons) ||
    coverage.reasons.length > 32 ||
    coverage.reasons.some((r) => typeof r !== "string" || r.length > 160) ||
    !Number.isSafeInteger(coverage.rows) ||
    coverage.rows < 0 ||
    !Number.isSafeInteger(coverage.courses) ||
    coverage.courses < 0 ||
    coverage.rows > 10000 ||
    coverage.courses > 400 ||
    [
      coverage.eligiblePages,
      coverage.attemptedPages,
      coverage.remainingPages,
      coverage.readablePages,
    ].some(
      (n) =>
        n !== undefined && (!Number.isSafeInteger(n) || n < 0 || n > 10000),
    ) ||
    (coverage.complete &&
      (coverage.reasons.length ||
        coverage.remainingPages ||
        (coverage.eligiblePages !== undefined &&
          coverage.attemptedPages !== undefined &&
          coverage.eligiblePages > coverage.attemptedPages)))
  )
    throw Error("Invalid coverage");
  const old = sourceState(data, source);
  const digest = createHash("sha256")
    .update(JSON.stringify(batch))
    .digest("hex");
  const same =
    old.scan?.id === batch.scanId && old.scan.device === device
      ? old.scan
      : undefined;
  if (
    same &&
    !same.report &&
    old.lastReceipt?.coverage?.reasons.includes("scan discarded by user")
  )
    throw Error("scan discarded");
  if (same && batch.sequence < same.next) {
    const ack = same.acks[batch.sequence];
    if (!ack || ack.digest !== digest) throw Error("Batch replay mismatch");
    return { data, receipt: ack.receipt, changed: false };
  }
  const archived = old.scanHistory;
  if (!same && old.scan?.id === batch.scanId)
    throw Error("Batch replay mismatch");
  if (archived?.ids.includes(batch.scanId)) {
    const ack = archived.recent.find((x) => x.id === batch.scanId);
    if (ack && ack.device === device && ack.digest === digest)
      return { data, receipt: ack.receipt, changed: false };
    // Old acknowledgements are compacted, but their IDs are never forgotten.
    throw Error("scan superseded");
  }
  assertScope(data, batch);
  if (
    batch.scanGeneration !== undefined ||
    old.issuedGeneration !== undefined
  ) {
    const generation = batch.scanGeneration;
    if (
      !Number.isSafeInteger(generation) ||
      generation! <= 0 ||
      generation! < (old.completedGeneration || 0)
    )
      throw Error("scan superseded");
    if (
      same
        ? same.generation !== generation
        : !old.scanReservations?.some(
            (r) =>
              r.id === batch.scanId &&
              r.device === device &&
              r.version === batch.syncConfigVersion &&
              r.generation === generation,
          )
    )
      throw Error("scan superseded");
  }
  if ((same?.next || 0) !== batch.sequence || (same && !same.report))
    throw Error("Unexpected batch sequence");
  if (!same && old.scan?.report && old.scan.version === batch.syncConfigVersion)
    throw Error("Finish previous scan before starting a new scan");
  let scanHistory = archived;
  if (!same && old.scan) {
    const ids = [...(archived?.ids || []), old.scan.id];
    if (ids.length > 30000) throw Error("Scan history storage limit reached");
    const final = old.scan.acks.at(-1);
    scanHistory = {
      ids,
      recent: [
        ...(archived?.recent || []),
        ...(final?.receipt.final
          ? [{ id: old.scan.id, device: old.scan.device, ...final }]
          : []),
      ].slice(-6),
    };
  }
  const report: Report = {
    source,
    outcome,
    items: [
      ...(same?.report?.items || []),
      ...items.map((row) => {
        try {
          const clean = portalRecord(row);
          if (clean.url) clean.url = stableLink(clean.url, source);
          return clean;
        } catch {
          return { course: "", title: "", type: "", sourceId: "invalid" };
        }
      }),
    ],
    courses: [
      ...new Set([...(same?.report?.courses || []), ...(courses || [])]),
    ],
    coverage,
  };
  if (
    same?.report &&
    (same.report.outcome !== outcome ||
      JSON.stringify(same.report.coverage) !== JSON.stringify(coverage))
  )
    throw Error("Scan metadata changed");
  if (
    report.items.length > coverage.rows ||
    report.courses!.length > coverage.courses ||
    report.items.length > 10000 ||
    bytes(report) > 1400000
  )
    throw Error("Scan storage limit reached; split or narrow the scan");
  if (
    batch.final &&
    (report.items.length !== coverage.rows ||
      report.courses!.length !== coverage.courses)
  )
    throw Error("Incomplete batch counts");
  const effective = {
    ...coverage,
    complete: batch.final && coverage.complete && outcome === "partial",
  };
  const result = batch.final ? applyCompanionReport(data, report) : undefined;
  const receipt: Receipt = {
    ...(result?.receipt || {
      source,
      outcome,
      received: report.items.length,
      added: 0,
      updated: 0,
      held: 0,
      skipped: 0,
      at: new Date().toISOString(),
    }),
    scanId: batch.scanId,
    sequence: batch.sequence,
    final: batch.final,
    coverage: effective,
  };
  const next = result?.data || data;
  const state = sourceState(next, source);
  return {
    changed: true,
    receipt,
    data: {
      ...next,
      companionSources: {
        ...next.companionSources,
        [source]: {
          ...state,
          lastReceipt: receipt,
          scanHistory,
          completedGeneration:
            batch.final && batch.scanGeneration !== undefined
              ? Math.max(old.completedGeneration || 0, batch.scanGeneration)
              : old.completedGeneration,
          currentAttempt: {
            outcome: receipt.outcome,
            at: receipt.at,
            coverage: effective,
          },
          scan: {
            id: batch.scanId,
            device,
            version: batch.syncConfigVersion,
            generation: batch.scanGeneration,
            next: batch.sequence + 1,
            acks: [...(same?.acks || []), { digest, receipt }],
            report: batch.final ? undefined : report,
          },
        },
      },
    },
  };
}

// Recovery is explicit: never silently discard an acknowledged partial scan.
export function discardScan(
  data: Data,
  scope: Scope,
  source: Report["source"],
  scanId: string,
): Data {
  assertScope(data, scope);
  const state = sourceState(data, source);
  if (!state.scan?.report || state.scan.id !== scanId)
    throw Error("Scan changed. Refresh status.");
  const coverage = {
    ...state.scan.report.coverage!,
    complete: false,
    reasons: ["scan discarded by user"],
  };
  const receipt: Receipt = {
    ...(state.lastReceipt || state.scan.acks.at(-1)!.receipt),
    coverage,
    final: false,
  };
  return {
    ...data,
    companionSources: {
      ...data.companionSources,
      [source]: {
        ...state,
        lastReceipt: receipt,
        currentAttempt: {
          outcome: "unavailable",
          at: new Date().toISOString(),
          coverage,
        },
        scan: { ...state.scan, report: undefined },
      },
    },
  };
}
