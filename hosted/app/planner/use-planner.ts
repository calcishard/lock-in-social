import { api } from "@/app/client";
import { empty, type Data } from "@/app/model";
import { useEffect, useRef, useState } from "react";

type SaveState =
  | "loading"
  | "ready"
  | "offline"
  | "saving"
  | "error"
  | "conflict";

// Keep at most one PUT in flight. The queued snapshot always includes every
// optimistic edit since the last PUT. Never replace a dirty draft on focus.
export function usePlanner() {
  const [data, set] = useState<Data>(empty),
    [state, status] = useState<SaveState>("loading");
  const latestRead = useRef(0);
  const rev = useRef(0),
    pending = useRef<Data | null>(null),
    busy = useRef(false);
  async function read() {
    if (busy.current || pending.current) return;
    const request = ++latestRead.current;
    const original = rev.current;
    try {
      const res = await api("/api/semester", { cache: "no-store" });
      if (!res.ok) throw Error();
      const o = (await res.json()) as { revision: number; data?: Data };
      if (
        request === latestRead.current &&
        !busy.current &&
        !pending.current &&
        original === rev.current &&
        original <= o.revision
      ) {
        rev.current = o.revision;
        set(o.data || empty);
        status("ready");
      }
    } catch {
      if (
        request === latestRead.current &&
        original === rev.current &&
        !pending.current &&
        !busy.current
      )
        status("offline");
    }
  }
  useEffect(() => {
    read();
    const warn = (e: BeforeUnloadEvent) => {
      if (pending.current || busy.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("focus", read);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("focus", read);
    };
  }, []);
  async function flush() {
    if (busy.current || !pending.current) return;
    busy.current = true;
    status("saving");
    while (pending.current) {
      const value: Data = pending.current;
      pending.current = null;
      try {
        const res = await api("/api/semester", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ revision: rev.current, data: value }),
        });
        if (!res.ok) {
          pending.current = pending.current || value;
          status(res.status === 409 ? "conflict" : "error");
          busy.current = false;
          return;
        }
        rev.current = ((await res.json()) as { revision: number }).revision;
      } catch {
        pending.current = pending.current || value;
        status("error");
        busy.current = false;
        return;
      }
    }
    busy.current = false;
    status("ready");
  }
  function save(data: Data) {
    pending.current = data;
    set(data);
    flush();
  }
  return {
    data,
    state,
    save,
    flush,
    read,
    reload: () => {
      pending.current = null;
      read();
    },
  };
}
