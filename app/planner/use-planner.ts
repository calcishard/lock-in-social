import { api, deviceKey } from "@/app/client";
import { empty, type Data } from "@/app/model";
import { createDelta } from "@/app/planner/delta";
import { reconcile } from "@/app/planner/reconcile";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

export type SaveState =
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
  semesterId?: string;
  syncConfigVersion?: number;
  portalTerm?: string;
  academicCalendar?: Data["academicCalendar"] | null;
  calendarItems?: Data["items"];
};

// The database remains authoritative. Revision notifications contain no planner data.
const refreshMs = 12000;

export function usePlanner() {
  const [data, set] = useState<Data>(empty);
  const [state, status] = useState<SaveState>("loading");
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [hasSavedCourses, setHasSavedCourses] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [formVersion, setFormVersion] = useState(0);
  const [revision, setRevision] = useState(0);
  const base = useRef<Snapshot>({ revision: 0, data: empty });
  const pending = useRef<Data | null>(null);
  const busy = useRef(false);
  const blocked = useRef(false);
  const loaded = useRef(false);
  const reading = useRef(false);
  const readSequence = useRef(0);
  const channel = useRef<BroadcastChannel | null>(null);
  const editing = useRef(false);

  const adoptSnapshot = useCallback((snapshot: Snapshot) => {
    base.current = snapshot;
    setRevision(snapshot.revision);
    loaded.current = true;
    setInitialLoaded(true);
    setHasSavedCourses(snapshot.data.courses.length > 0);
  }, []);

  const responseError = useCallback((code: number) => {
    if (code === 401)
      return "Sign-in expired or your account changed. Download your draft before signing in again.";
    if (code === 403)
      return "The server did not permit this edit. Download your draft before reloading.";
    if (code === 400 || code === 422)
      return "The server rejected these planner details. Check the dates, time zone and course settings, then save again.";
    if (code === 413)
      return "This planner exceeds the storage limit. Download your draft before reducing its size.";
    if (code === 429) return "Too many requests. Wait a moment and retry.";
    return "Could not save to the server. Your draft is still here; try again.";
  }, []);

  const fetchSnapshot = useCallback(async (): Promise<Snapshot> => {
    const res = await api("/api/semester", {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw Error(responseError(res.status));
    return res.json();
  }, [responseError]);
  const readSnapshot = useCallback(
    async (checkOnly = false, force = false) => {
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
            signal: AbortSignal.timeout(15000),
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
          adoptSnapshot(snapshot);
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
    },
    [adoptSnapshot, fetchSnapshot],
  );
  const pollRead = useEffectEvent(readSnapshot);
  useEffect(() => {
    const initial = setTimeout(() => void pollRead(), 0);
    const warn = (e: BeforeUnloadEvent) => {
      if (pending.current || busy.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    const poll = () => {
      if (!document.hidden) void pollRead(true);
    };
    const refresh = () => {
      if (!document.hidden) void pollRead();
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
          void pollRead();
      };
    }
    window.addEventListener("beforeunload", warn);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(initial);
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
    setSaveError("");
    let retried = false;
    try {
      while (pending.current) {
        const previous = base.current;
        const value: Data = pending.current;
        // Keep the draft in memory until the server acknowledges it.
        const res = await api("/api/semester", {
          method: "PUT",
          signal: AbortSignal.timeout(15000),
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
        if (!res.ok) throw Error(responseError(res.status));
        const saved = (await res.json()) as Saved;
        if (
          !Number.isSafeInteger(saved?.revision) ||
          saved.revision <= previous.revision
        )
          throw Error(
            "The server did not acknowledge your save. Retry to verify your draft.",
          );
        const canonical = {
          ...value,
          earned: saved.earned,
          tables: saved.tables,
          solo: saved.solo,
          courseIds: saved.courseIds,
          semesterId: saved.semesterId,
          syncConfigVersion: saved.syncConfigVersion,
          portalTerm: saved.portalTerm,
          academicCalendar:
            saved.academicCalendar === null
              ? undefined
              : (saved.academicCalendar ?? value.academicCalendar),
          items: saved.calendarItems ?? value.items,
        };
        const queued: Data = pending.current || value;
        adoptSnapshot({ revision: saved.revision, data: canonical });
        const queuedReconciled =
          queued !== value && saved.calendarItems
            ? reconcile(value, queued, canonical)
            : undefined;
        if (queuedReconciled === null) {
          pending.current = queued;
          blocked.current = true;
          status("conflict");
          return;
        }
        pending.current =
          queued === value
            ? null
            : {
                ...(queuedReconciled || queued),
                earned: saved.earned,
                tables: saved.tables,
                solo: saved.solo,
                courseIds: saved.courseIds,
                semesterId: saved.semesterId,
                syncConfigVersion: saved.syncConfigVersion,
                portalTerm: saved.portalTerm,
                academicCalendar: canonical.academicCalendar,
              };
        set(pending.current || canonical);
        channel.current?.postMessage({ revision: saved.revision });
        retried = false;
      }
      status("ready");
    } catch (error) {
      setSaveError(
        error instanceof Error && error.message
          ? error.message
          : "Could not save. Try again.",
      );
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
  const read = useCallback(() => readSnapshot(), [readSnapshot]);
  const readNow = useCallback(() => readSnapshot(false, true), [readSnapshot]);
  const setEditing = useCallback(
    (value: boolean) => {
      const wasEditing = editing.current;
      editing.current = value;
      if (wasEditing && !value) void readSnapshot(true);
    },
    [readSnapshot],
  );
  return {
    data,
    state,
    initialLoaded,
    hasSavedCourses,
    saveError,
    formVersion,
    revision,
    save,
    flush,
    read,
    readNow,
    setEditing,
    downloadDraft,
    reload: async () => {
      if (busy.current) return;
      if (!window.confirm("Discard unsaved edits and load the server version?"))
        return;
      const draft = pending.current;
      busy.current = true;
      status("saving");
      try {
        const snapshot = await fetchSnapshot();
        // An edit submitted while this request was in flight takes priority.
        if (pending.current !== draft) {
          setSaveError("Newer unsaved edits were kept. Save again when ready.");
          status(blocked.current ? "conflict" : "error");
          return;
        }
        pending.current = null;
        blocked.current = false;
        adoptSnapshot(snapshot);
        set(snapshot.data);
        setFormVersion((version) => version + 1);
        setSaveError("");
        status("ready");
      } catch (error) {
        setSaveError(
          error instanceof Error
            ? error.message
            : "Unable to reload. Your draft is still here.",
        );
        status(blocked.current ? "conflict" : "error");
      } finally {
        busy.current = false;
      }
    },
  };
}
