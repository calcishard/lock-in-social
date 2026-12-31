import { api } from "@/app/client";
import {
  type SessionReceipt,
  type TableState,
} from "@/app/social/rooms/room-model";
import { useEffect, useRef, useState } from "react";

// Off-screen polling only needs the current seat. A full room has a choices list.
type SeatSnapshot = Pick<TableState, "mine" | "now"> & { choices?: never };
type RoomSnapshot = SeatSnapshot | TableState;

export function useStudyRoom(
  enabled: boolean,
  shown: boolean,
  afterSave: () => Promise<void>,
  scope: { semesterId?: string; courseIds?: string[] },
) {
  const [state, set] = useState<RoomSnapshot | null>(null),
    [desired, select] = useState(""),
    [error, say] = useState(""),
    [busy, wait] = useState(false),
    [receipt, recap] = useState<SessionReceipt | null>(null);
  const at = useRef(0),
    seq = useRef(0),
    writing = useRef(false),
    lastBeat = useRef(0),
    latest = useRef<RoomSnapshot | null>(null);

  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const [ready, loaded] = useState(false);
  const mine = state?.mine;
  async function refresh(
    action:
      | ""
      | "join"
      | "cheer"
      | "pause"
      | "resume"
      | "finish"
      | "discard" = "",
    course?: number,
  ) {
    if (writing.current) return;
    const call = ++seq.current;
    const old = latest.current;
    const session = old?.mine?.session;
    const beat =
      !action &&
      session &&
      !old?.mine?.unbound &&
      Date.now() - lastBeat.current >= 11500 &&
      !document.hidden;
    const type = action || (beat ? "beat" : "");
    const minimal = !shown && !type && !session;
    if (action) {
      writing.current = true;
      wait(true);
    }
    try {
      const r = await api(
        "/api/rooms" +
          (type
            ? ""
            : minimal
              ? "?mine=1"
              : "?room=" + encodeURIComponent(desired)),
        type
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: type,
                course,
                semesterId: scopeRef.current.semesterId,
                courseId:
                  course === undefined
                    ? undefined
                    : scopeRef.current.courseIds?.[course],
                session,
                room: old?.choices ? old.selected : old?.mine?.room,
              }),
            }
          : { cache: "no-store" },
      );
      const response: unknown = await r.json();
      if (call !== seq.current) return;
      if (!r.ok) {
        if (r.status === 409 && session) {
          latest.current = null;
          set(null);
          lastBeat.current = 0;
          void afterSave();
        }
        throw Error(
          (response as { message?: string } | null)?.message ||
            "Couldn’t reach the room.",
        );
      }
      say("");
      if (type === "finish") {
        recap(response as SessionReceipt);
        const empty = old?.choices ? { ...old, mine: null } : null;
        latest.current = empty;
        set(empty);
        lastBeat.current = 0;
        await afterSave();
      } else {
        const data = response as RoomSnapshot;
        at.current = Date.now();
        if (type) lastBeat.current = Date.now();
        if (type === "join" || type === "discard") recap(null);
        latest.current = data;
        set(data);
        loaded(true);
        if (minimal && data.mine) lastBeat.current = 0;
        if (type === "discard") await afterSave();
      }
    } catch (e) {
      if (call === seq.current && !shown) loaded(true);
      if (call === seq.current) say((e as Error).message || "Reconnecting…");
    } finally {
      if (action) {
        writing.current = false;
        wait(false);
      }
    }
  }
  useEffect(() => {
    if (!enabled) return;
    let polling = false;
    const pulse = () => {
      if (document.hidden || polling) return;
      polling = true;
      void refresh().finally(() => {
        polling = false;
      });
    };
    pulse();
    const interval = setInterval(pulse, shown ? 4500 : mine ? 12500 : 30000);
    document.addEventListener("visibilitychange", pulse);
    window.addEventListener("focus", pulse);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", pulse);
      window.removeEventListener("focus", pulse);
      if (!writing.current) seq.current++;
    };
  }, [enabled, shown, desired, mine?.session]);
  function choose(id: string) {
    if (writing.current || latest.current?.mine) return;
    seq.current++;
    select(id);
    set(null);
    latest.current = null;
    recap(null);
  }
  return {
    state,
    ready,
    mine,
    busy,
    error,
    receipt,
    clear: () => recap(null),
    refresh,
    choose,
    at,
  };
}
