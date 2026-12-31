import { api, post } from "@/app/client";
import { type Appearance } from "@/app/profile/appearance";
import { medals } from "@/app/social/achievements";
import { useCallback, useEffect, useRef, useState } from "react";

export type Viewer = { handle: string };
export type Earned = Record<string, string>;
export type PersonCard = Viewer & {
  appearance: Appearance;
  live: boolean;
  table?: string;
  ranked: boolean;
};
export type Person = PersonCard & {
  bio: string;
  level: number;
  weekly: number | null;
  awards: Earned;
};
type Social = {
  invites: number;
  incomingCount: number;
  nextCursor: string | null;
  me: Person & { share: boolean; ranked: boolean };
  friends: PersonCard[];
  outgoing: string[];
  blocked: string[];
  incoming: string[];
};
export function useFriends(status: string, handle: string, active: boolean) {
  const [state, set] = useState<Social | null>(null);
  const [roster, setRoster] = useState<{ cursor: string; data: Social } | null>(
    null,
  );
  const [cursors, setCursors] = useState([""]);
  const cursor = cursors[cursors.length - 1];
  const [error, fail] = useState("");
  const [reward, unlock] = useState("");
  const last = useRef<Earned | null>(null);
  const pending = useRef(new Map<string, Promise<void>>());
  const sequence = useRef(0);
  const applied = useRef(0);
  const rosterApplied = useRef(0);
  const generation = useRef(0);
  const request = useCallback(
    (full: boolean, page = "", force = false) => {
      const key = full ? "page:" + page : "summary";
      if (force) {
        generation.current++;
        pending.current.clear();
      }
      const existing = pending.current.get(key);
      if (existing) return existing;
      const id = ++sequence.current,
        epoch = generation.current;
      const job = (async () => {
        try {
          const res = await api(
            "/api/friends?" +
              (full ? "cursor=" + encodeURIComponent(page) : "summary=1"),
            { cache: "no-store" },
          );
          if (!res.ok) throw Error();
          const v: Social = await res.json();
          if (epoch !== generation.current) return;
          if (v.me.handle !== handle) throw Error("Account changed");
          if (full && id >= rosterApplied.current) {
            rosterApplied.current = id;
            setRoster({ cursor: page, data: v });
          }
          if (id >= applied.current) {
            applied.current = id;
            if (last.current) {
              const earned = medals.filter(
                ([k]) => v.me.awards[k] && !last.current![k],
              );
              if (earned.length) unlock(earned.map((m) => m[1]).join(" · "));
            }
            last.current = v.me.awards;
            set(v);
          }
          fail("");
        } catch {
          if (epoch === generation.current) {
            if (full && id >= rosterApplied.current) {
              rosterApplied.current = id;
              setRoster(null);
            }
            fail("Couldn’t refresh friends. Try again.");
          }
        }
      })();
      pending.current.set(key, job);
      void job.finally(() => {
        if (pending.current.get(key) === job) pending.current.delete(key);
      });
      return job;
    },
    [handle],
  );
  const refresh = useCallback(
    () => request(active, cursor),
    [request, active, cursor],
  );
  const refreshSummary = useCallback(() => request(false), [request]);
  // Acknowledged saves only refresh the compact badge/profile summary.
  useEffect(() => {
    if (status === "ready") void refreshSummary();
  }, [status, refreshSummary]);
  useEffect(() => {
    let lastPoll = 0;
    const poll = () => {
      if (document.hidden || Date.now() - lastPoll < 2000) return;
      lastPoll = Date.now();
      void refresh();
    };
    const initial = setTimeout(poll, 0);
    const id = setInterval(poll, active ? 25000 : 60000);
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);
    return () => {
      clearTimeout(initial);
      clearInterval(id);
      window.removeEventListener("focus", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [active, refresh]);
  useEffect(() => {
    if (!reward) return;
    const id = setTimeout(() => unlock(""), 4600);
    return () => clearTimeout(id);
  }, [reward]);
  const page = active && roster?.cursor === cursor ? roster.data : null;
  const view =
    state && (!active || page)
      ? {
          ...state,
          friends: page?.friends ?? [],
          incoming: page?.incoming ?? [],
          outgoing: page?.outgoing ?? [],
          blocked: page?.blocked ?? [],
          nextCursor: page?.nextCursor ?? null,
        }
      : null;
  async function act(action: string, params: object = {}) {
    let message = "";
    try {
      await post("friends", { action, ...params });
      // Never retain an obsolete relationship/consent view after mutation.
      setRoster(null);
    } catch (e) {
      message = (e as Error).message;
    }
    await request(active, cursor, true);
    if (message) {
      fail(message);
      return false;
    }
    return true;
  }
  return {
    state: view,
    summary: state,
    act,
    refresh,
    refreshSummary,
    error,
    reward,
    next: () => {
      if (page?.nextCursor) setCursors((old) => [...old, page.nextCursor!]);
    },
    previous: () =>
      setCursors((old) => (old.length > 1 ? old.slice(0, -1) : old)),
    hasPrevious: cursors.length > 1,
  };
}

export function usePresence(running: boolean, share: boolean) {
  useEffect(() => {
    if (!share || !running) return;
    const beat = (live: boolean) =>
      post("friends", { action: "presence", live }).catch(() => {});
    void beat(true);
    const id = setInterval(() => void beat(true), 30000);
    return () => {
      clearInterval(id);
      void beat(false);
    };
  }, [running, share]);
}
