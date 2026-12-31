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
    sequence: number;
    final: boolean;
    coverage: Coverage;
  };
export const MAX_BATCH_BYTES = 450000;
const bytes = (v: unknown) =>
  new TextEncoder().encode(JSON.stringify(v)).length;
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
    (coverage.complete && (coverage.reasons.length || coverage.remainingPages))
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
  if (same && batch.sequence < same.next) {
    const ack = same.acks[batch.sequence];
    if (!ack || ack.digest !== digest) throw Error("Batch replay mismatch");
    return { data, receipt: ack.receipt, changed: false };
  }
  assertScope(data, batch);
  if (
    same &&
    !same.report &&
    old.lastReceipt?.coverage?.reasons.includes("scan discarded by user")
  )
    throw Error("scan discarded");
  if ((same?.next || 0) !== batch.sequence || (same && !same.report))
    throw Error("Unexpected batch sequence");
  if (!same && old.scan?.report && old.scan.version === batch.syncConfigVersion)
    throw Error("Finish previous scan before starting a new scan");
  const report: Report = {
    source,
    outcome,
    items: [
      ...(same?.report?.items || []),
      ...items.map((row) => {
        try {
          if (!row || typeof row !== "object") throw Error("Invalid row");
          const limits = {
            course: 40,
            title: 160,
            type: 40,
            sourceId: 100,
            date: 10,
            time: 5,
            end: 5,
            assigned: 10,
            room: 100,
            url: 2048,
          } as const;
          const entries = Object.entries(limits).flatMap(([k, n]) => {
            const value = row[k as keyof typeof limits];
            if (value === undefined) return [];
            if (typeof value !== "string" || value.length > n)
              throw Error("Invalid field");
            return [[k, value]];
          });
          const clean = Object.fromEntries(entries) as Report["items"][number];
          if (clean.url) clean.url = stableLink(clean.url, source);
          clean.identityConfidence =
            row.identityConfidence === "text"
              ? "text"
              : row.identityConfidence === "portal"
                ? "portal"
                : undefined;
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
          currentAttempt: { outcome, at: receipt.at, coverage: effective },
          scan: {
            id: batch.scanId,
            device,
            version: batch.syncConfigVersion,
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
