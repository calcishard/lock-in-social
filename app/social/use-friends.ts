import { api, post } from "@/app/client";
import { type Appearance } from "@/app/profile/appearance";
import { medals } from "@/app/social/achievements";
import { useEffect, useRef, useState } from "react";

export type Viewer = { handle: string };
export type Earned = Record<string, string>;
type Person = Viewer & {
  appearance: Appearance;
  bio: string;
  level: number;
  live: boolean;
  table?: string;
  weekly: number | null;
  awards: Earned;
};
type Social = {
  invites: number;
  me: Person & { share: boolean; ranked: boolean };
  friends: Person[];
  outgoing: string[];
  blocked: string[];
  incoming: string[];
};
export function useFriends(status: string, running: boolean, handle: string) {
  const [state, set] = useState<Social | null>(null),
    [error, fail] = useState(""),
    [reward, unlock] = useState("");
  const request = useRef(0),
    last = useRef<Earned | null>(null);
  async function refresh() {
    const id = ++request.current;
    try {
      const res = await api("/api/friends", { cache: "no-store" });
      if (!res.ok) throw Error();
      const v: Social = await res.json();
      if (id !== request.current) return;
      // Do not reload the planner (which may have an unsaved draft) or
      // display data from a different signed-in account.
      if (v.me.handle !== handle) throw Error("Account changed");
      if (last.current) {
        const earned = medals.filter(
          ([k]) => v.me.awards[k] && !last.current![k],
        );
        if (earned.length) unlock(earned.map((m) => m[1]).join(" · "));
      }
      last.current = v.me.awards;
      set(v);
      fail("");
    } catch {
      if (id === request.current) {
        set(null);
        fail("Couldn’t refresh friends. Try again.");
      }
    }
  }
  useEffect(() => {
    if (status === "ready") void refresh();
  }, [status]);
  useEffect(() => {
    let polling = false;
    const poll = () => {
      if (document.hidden || polling) return;
      polling = true;
      void refresh().finally(() => {
        polling = false;
      });
    };
    const id = setInterval(poll, 25000);
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  }, []);
  useEffect(() => {
    if (!state?.me.share || !running) return;
    const beat = (live: boolean) =>
      post("friends", { action: "presence", live }).catch(() => {});
    void beat(true);
    const id = setInterval(() => void beat(true), 30000);
    return () => {
      clearInterval(id);
      void beat(false);
    };
  }, [running, state?.me.share]);
  useEffect(() => {
    if (!reward) return;
    const id = setTimeout(() => unlock(""), 4600);
    return () => clearTimeout(id);
  }, [reward]);
  async function act(action: string, params: object = {}) {
    let message = "";
    try {
      await post("friends", { action, ...params });
    } catch (e) {
      message = (e as Error).message;
    }
    await refresh();
    if (message) {
      fail(message);
      return false;
    }
    return true;
  }
  return { state, act, refresh, error, reward };
}
