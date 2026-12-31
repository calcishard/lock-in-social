// Transport chunks stay below both server caps. Persist exact envelopes before upload.
/** @param {number | undefined} [scanGeneration] */
export function makeBatches(
  report,
  cfg,
  coverage,
  scanId = crypto.randomUUID(),
  scanGeneration = undefined,
) {
  const base = {
    semesterId: cfg.semesterId,
    syncConfigVersion: cfg.syncConfigVersion,
    scanId,
    ...(scanGeneration !== undefined ? { scanGeneration } : {}),
    source: report.source,
    outcome: report.outcome,
    coverage,
  };
  const batches = [];
  const bytes = (v) => new TextEncoder().encode(JSON.stringify(v)).length;
  let items = [],
    courses = [],
    used = 0;
  const envelope = (final = false) => ({
    ...base,
    sequence: batches.length,
    final,
    items,
    courses,
  });
  const reset = () => {
    items = [];
    courses = [];
    used = bytes(envelope()) + 4;
  };
  const flush = () => {
    batches.push(envelope());
    reset();
  };
  reset();
  for (const code of report.courses || []) {
    const cost = bytes(code) + 1;
    if (used + cost > 450000) flush();
    courses.push(code);
    used += cost;
  }
  for (const item of report.items) {
    const cost = bytes(item) + 1;
    if (items.length >= 400 || used + cost > 450000) flush();
    if (used + cost > 450000)
      throw Error("Record exceeds Companion batch limit");
    items.push(item);
    used += cost;
  }
  batches.push(envelope(true));
  return batches;
}
