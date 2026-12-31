import { api, deviceKey } from "@/app/client";
import { empty, type Data } from "@/app/model";
import { createDelta } from "@/app/planner/delta";
import { reconcile } from "@/app/planner/reconcile";
import { useEffect, useRef, useState } from "react";

type SaveState =
  | "loading"
  | "ready"
  | "offline"
  | "saving"
  | "error"
  | "conflict";
type Snapshot = { revision: number; data: Data };
type Saved = {
  revision: number;
  earned: Data["earned"];
  tables?: Data["tables"];
  solo?: Data["solo"];
  courseIds?: Data["courseIds"];
};

// The database remains authoritative. Revision notifications contain no planner data.
const refreshMs = 12000;

export function usePlanner() {
  const [data, set] = useState<Data>(empty);
  const [state, status] = useState<SaveState>("loading");
  const base = useRef<Snapshot>({ revision: 0, data: empty });
  const pending = useRef<Data | null>(null);
  const busy = useRef(false);
  const blocked = useRef(false);
  const loaded = useRef(false);
  const reading = useRef(false);
  const readSequence = useRef(0);
  const channel = useRef<BroadcastChannel | null>(null);
  const editing = useRef(false);

  async function fetchSnapshot(): Promise<Snapshot> {
    const res = await api("/api/semester", { cache: "no-store" });
    if (!res.ok) throw Error("Could not load planner");
    return res.json();
  }
  async function read(checkOnly = false, force = false) {
    if (
      (!force && editing.current) ||
      (checkOnly && reading.current) ||
      busy.current ||
      pending.current
    )
      return;
    const sequence = ++readSequence.current;
    reading.current = true;
    const original = base.current;
    try {
      if (checkOnly && loaded.current) {
        const res = await api("/api/semester?revisionOnly=1", {
          cache: "no-store",
        });
        if (!res.ok) throw Error();
        const { revision } = (await res.json()) as { revision: number };
        if (revision === original.revision) return;
      }
      const snapshot = await fetchSnapshot();
      if (
        sequence === readSequence.current &&
        (force || !editing.current) &&
        !busy.current &&
        !pending.current &&
        original === base.current &&
        snapshot.revision >= original.revision
      ) {
        const changed =
          !loaded.current || snapshot.revision !== original.revision;
        loaded.current = true;
        base.current = snapshot;
        if (changed || !checkOnly) set(snapshot.data);
        if (changed)
          channel.current?.postMessage({ revision: snapshot.revision });
        status("ready");
      }
    } catch {
      // A transient network issue must not hide a previously loaded planner.
      if (
        sequence === readSequence.current &&
        !loaded.current &&
        !pending.current &&
        !busy.current
      )
        status("offline");
    } finally {
      if (sequence === readSequence.current) reading.current = false;
    }
  }
  useEffect(() => {
    void read();
    const warn = (e: BeforeUnloadEvent) => {
      if (pending.current || busy.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    const poll = () => {
      if (!document.hidden) void read(true);
    };
    const refresh = () => {
      if (!document.hidden) void read();
    };
    const interval = setInterval(poll, refreshMs);
    if (typeof BroadcastChannel !== "undefined") {
      const bus = new BroadcastChannel(deviceKey("planner-revision"));
      channel.current = bus;
      bus.onmessage = (event) => {
        if (
          Number.isSafeInteger(event.data?.revision) &&
          event.data.revision > base.current.revision
        )
          void read();
      };
    }
    window.addEventListener("beforeunload", warn);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(interval);
      channel.current?.close();
      channel.current = null;
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  async function flush() {
    if (busy.current || blocked.current || !pending.current) return;
    busy.current = true;
    status("saving");
    let retried = false;
    try {
      while (pending.current) {
        const previous = base.current;
        const value: Data = pending.current;
        // Keep the draft in memory until the server acknowledges it.
        const res = await api("/api/semester", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            revision: previous.revision,
            patch: createDelta(previous.data, value),
          }),
        });
        if (res.status === 409) {
          const fresh = await fetchSnapshot();
          const draft: Data = pending.current || value;
          const merged: Data | false | null =
            !retried && reconcile(previous.data, draft, fresh.data);
          if (!merged) {
            blocked.current = true;
            status("conflict");
            return;
          }
          retried = true;
          base.current = fresh;
          pending.current = merged;
          set(merged);
          continue;
        }
        if (!res.ok) throw Error();
        const saved = (await res.json()) as Saved;
        const canonical = {
          ...value,
          earned: saved.earned,
          tables: saved.tables,
          solo: saved.solo,
          courseIds: saved.courseIds,
        };
        const queued: Data = pending.current || value;
        base.current = { revision: saved.revision, data: canonical };
        loaded.current = true;
        pending.current =
          queued === value
            ? null
            : {
                ...queued,
                earned: saved.earned,
                tables: saved.tables,
                solo: saved.solo,
                courseIds: saved.courseIds,
              };
        set(pending.current || canonical);
        channel.current?.postMessage({ revision: saved.revision });
        retried = false;
      }
      status("ready");
    } catch {
      status("error");
    } finally {
      busy.current = false;
    }
  }
  function save(next: Data) {
    pending.current = next;
    set(next);
    if (!blocked.current) void flush();
  }
  function downloadDraft() {
    if (!pending.current) return;
    const link = document.createElement("a");
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(pending.current, null, 2)], {
        type: "application/json",
      }),
    );
    link.href = url;
    link.download = "lock-in-unsaved-draft.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return {
    data,
    state,
    save,
    flush,
    read: () => read(),
    readNow: () => read(false, true),
    setEditing: (value: boolean) => {
      const wasEditing = editing.current;
      editing.current = value;
      if (wasEditing && !value) void read(true);
    },
    downloadDraft,
    reload: () => {
      if (busy.current) return;
      if (!window.confirm("Discard unsaved edits and load the server version?"))
        return;
      void fetchSnapshot()
        .then((snapshot) => {
          pending.current = null;
          blocked.current = false;
          base.current = snapshot;
          set(snapshot.data);
          status("ready");
        })
        .catch(() => status("conflict"));
    },
  };
}
