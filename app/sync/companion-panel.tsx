import { api, post } from "@/app/client";
import type { SourceStates } from "@/app/sync/companion-contract";
import type { Receipt } from "@/app/sync/companion";
import { useEffect, useState } from "react";

const labels = {
  partial: "Visible pages checked",
  open_required: "Open portal pages",
  sign_in: "Sign in required",
  unavailable: "Could not read pages",
};
export function CompanionPanel() {
  const [status, set] = useState<{
    devices: number;
    semesterId: string;
    syncConfigVersion: number;
    receipts: Receipt[];
    sources?: SourceStates;
  } | null>(null);
  const [message, say] = useState("");
  const refresh = () =>
    void api("/api/companion")
      .then(async (r) => {
        if (r.ok) set(await r.json());
      })
      .catch(() => {});
  useEffect(() => {
    refresh();
    window.addEventListener("focus", refresh);
    const timer = setInterval(refresh, 30000);
    return () => {
      window.removeEventListener("focus", refresh);
      clearInterval(timer);
    };
  }, []);
  return (
    <details>
      <summary>
        Lock In Companion ·{" "}
        {status?.devices
          ? status.devices + " paired browser(s)"
          : "not connected"}
      </summary>
      <p>
        Install the Chrome companion, pair it from its popup while signed into
        this Site, then open your course lists, assignments, content, and
        timetable pages. The extension imports only supported visible
        information. Initial imports await your approval in the planner. It
        never accesses assessment attempts.
      </p>
      {status?.receipts.map((r) => (
        <div className="cut" key={r.source}>
          <b>{r.source}</b>
          <small>
            {r.pending !== undefined
              ? r.pending + " records awaiting review"
              : labels[r.outcome] +
                " · " +
                (r.coursesAdded || 0) +
                " courses added"}{" "}
            · {r.received} detected · {r.added} new · {r.updated} updated ·{" "}
            {r.held} held · {r.skipped} skipped ·{" "}
            {new Date(r.at).toLocaleString()}
            {r.conflicts
              ? " · " + r.conflicts + " conflicting observations"
              : ""}
            {r.final === false ? " · Batch saved; more queued" : ""}
            {r.coverage?.complete === false
              ? " · Incomplete coverage: " + r.coverage.reasons.join(", ")
              : ""}
            {status.sources?.[r.source]?.lastConfirmedAt
              ? " · Last confirmed " +
                new Date(
                  status.sources[r.source]!.lastConfirmedAt!,
                ).toLocaleString()
              : ""}
          </small>
          {r.final === false &&
            r.scanId &&
            !r.coverage?.reasons.includes("scan discarded by user") && (
              <button
                className="ghost"
                onClick={async () => {
                  if (
                    !confirm(
                      "Discard this incomplete scan? Already accepted batches in this scan will need to be collected again. Existing planner items will not be deleted.",
                    )
                  )
                    return;
                  try {
                    await post("companion", {
                      action: "discard_scan",
                      semesterId: status.semesterId,
                      syncConfigVersion: status.syncConfigVersion,
                      source: r.source,
                      scanId: r.scanId,
                    });
                    say("Incomplete scan discarded. Sync again.");
                    refresh();
                  } catch (e) {
                    say((e as Error).message);
                  }
                }}
              >
                Discard incomplete scan
              </button>
            )}
        </div>
      ))}
      {!!status?.devices && (
        <button
          className="ghost"
          onClick={async () => {
            try {
              await post("companion", { action: "revoke" });
              say(
                "All companion connections revoked. Each browser stops at its next authorization check; it must reconnect before scanning again.",
              );
              refresh();
            } catch {
              say("Could not revoke. Try again.");
            }
          }}
        >
          Disconnect all companion browsers
        </button>
      )}
      {message && <p role="status">{message}</p>}
      <button className="ghost" onClick={refresh}>
        Refresh status
      </button>
    </details>
  );
}
