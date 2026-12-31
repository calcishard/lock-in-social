// Present the actual sync receipt, not a connection-only success claim.
export function portalStatus(state, source) {
  if (state.enabledSources?.[source] === false)
    return {
      label: "Disabled",
      tone: "neutral",
      summary: "Automatic and manual sync paused for this portal.",
    };
  // Older versions stored connection-test receipts. They are not imports.
  const result = state.results?.find(
    (r) => r.source === source && !r.diagnostic,
  );
  if (state.running && state.activeSource === source)
    return { label: "Checking…", tone: "checking", summary: "", detail: "" };
  if (!result)
    return { label: "Not checked", tone: "", summary: "", detail: "" };
  const detail = [
    state.lastAttempt?.[source]
      ? "Last attempted: " +
        new Date(state.lastAttempt[source]).toLocaleString()
      : "",
    state.last?.[source]
      ? "Last verified: " + new Date(state.last[source]).toLocaleString()
      : "",
    state.nextRetry?.[source]
      ? "Next retry: " + new Date(state.nextRetry[source]).toLocaleString()
      : "",
    result.at ? new Date(result.at).toLocaleString() : "",
    result.detail || "",
    result.coverage?.complete === false
      ? "Incomplete coverage: " +
        (result.coverage.reasons.join(", ") || "more batches queued")
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  if (result.outcome !== "partial")
    return {
      label:
        {
          open_required: "Open portal",
          sign_in: "Sign in required",
          unavailable: "Unavailable",
        }[result.outcome] || "Check needed",
      tone: "warn",
      summary:
        result.detail?.split(" Scanned ")[0] ||
        "Open the portal and sync again.",
      detail,
    };
  if (result.final === false)
    return {
      label: "Batch queued",
      tone: "warn",
      summary: "Earlier batches saved; more records pending.",
      detail,
    };
  if (result.pending === 0 && result.detectedCourses === 0)
    return {
      label: "No matching records",
      tone: "warn",
      summary: "0 courses detected · 0 records",
      detail,
    };
  if (result.pending !== undefined)
    return {
      label: "Awaiting review",
      tone: "pending",
      summary: [
        result.detectedCourses !== undefined
          ? result.detectedCourses +
            (result.detectedCourses === 1
              ? " course detected"
              : " courses detected")
          : "",
        result.pending + " records",
        "Confirm in Lock In",
        result.incomplete || result.coverage?.complete === false
          ? "Partial scan"
          : "",
      ]
        .filter(Boolean)
        .join(" · "),
      detail,
    };
  const counts = [
    result.coursesAdded ? result.coursesAdded + " courses added" : "",
    (result.received || 0) + " detected",
    (result.added || 0) + " new",
    result.updated ? result.updated + " updated" : "",
    result.held ? result.held + " held" : "",
    result.skipped ? result.skipped + " skipped" : "",
  ].filter(Boolean);
  return {
    label: result.incomplete
      ? "Partial scan"
      : result.received || result.coursesAdded
        ? "Pages checked"
        : "No matching records",
    tone:
      result.incomplete || !(result.received || result.coursesAdded)
        ? "warn"
        : "ok",
    summary: counts.join(" · "),
    detail,
  };
}
