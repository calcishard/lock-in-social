import { radius } from "@/app/planner/location";
import { accuracyLabel, waitForReading } from "@/app/planner/location-reading";
import { useEffect, useRef, useState } from "react";

export function useLocationReading(scope: string | undefined) {
  const [reading, setReading] = useState<{
    scope: string | undefined;
    accuracy: number | null;
  } | null>(null);
  const accuracy =
    reading?.scope === scope ? (reading?.accuracy ?? null) : null;
  const [scanning, scan] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => {
      active.current?.abort();
    };
  }, [scope]);
  async function measure() {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const setAccuracy = (accuracy: number | null) =>
      setReading({ scope, accuracy });
    setAccuracy(null);
    scan(true);
    try {
      return await waitForReading(controller.signal, setAccuracy);
    } finally {
      if (controller === active.current) {
        active.current = null;
        scan(false);
      }
    }
  }
  const display =
    accuracy !== null || scanning ? (
      <div className="fix-meter">
        <div>
          <strong>
            {accuracy === null
              ? "Waiting for location…"
              : "Best accuracy " + accuracyLabel(accuracy)}
          </strong>
          <small>
            {accuracy === null
              ? "Up to 20 seconds"
              : accuracy <= radius
                ? "Meets the 40 m accuracy requirement"
                : scanning
                  ? "Waiting for 40 m or better…"
                  : "Needs 40 m or better"}
          </small>
        </div>
        {scanning && (
          <button
            className="ghost"
            type="button"
            onClick={() => active.current?.abort()}
          >
            Stop
          </button>
        )}
      </div>
    ) : null;
  return { measure, display, scanning };
}
