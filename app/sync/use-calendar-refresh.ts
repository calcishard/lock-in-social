import { post } from "@/app/client";
import { useEffect, useEffectEvent } from "react";

type Result = {
  error?: string;
  added?: number;
  updated?: number;
  held?: number;
};
export function useCalendarRefresh(
  read: () => void,
  notify: (message: string) => void,
) {
  const refresh = useEffectEvent(async () => {
    if (document.hidden) return;
    try {
      const results = await post<Result[]>("feeds", { action: "refreshAll" });
      if (!results.length) return;
      window.dispatchEvent(new Event("sync-health"));
      // A verified reversion can clear a date suggestion without changing the counts.
      if (results.some((r) => !r.error)) read();
      if (results.some((r) => r.added || r.updated || r.held)) {
        notify(
          results.some((r) => r.held)
            ? "Review changed dates in Import & sync."
            : "Calendar updated",
        );
      } else if (results.some((r) => r.error))
        notify("Calendar unavailable. Check Import & sync.");
    } catch {
      /* A failed background poll should not interrupt editing. */
    }
  });
  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), 3600000);
    return () => clearInterval(id);
  }, []);
}
