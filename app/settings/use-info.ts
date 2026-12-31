import { api } from "@/app/client";
import { useEffect, useState } from "react";

type Report = { category: string; created: number; detail: string; id: string };
type Info = {
  devices: number;
  share: boolean;
  ranked: boolean;
  requests: boolean;
  group: boolean;
  reports: Report[];
  health: Record<
    string,
    {
      ok: boolean;
      at: number;
      count: number;
      added: number;
      updated: number;
      held: number;
    }
  >;
  links: { source: string; checked: number; count: number }[];
};
export async function control(body?: object, path = "") {
  const r = await api(
    "/api/control" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const data = (await r.json()) as Info & {
    message?: string;
    deleted?: boolean;
    pending?: boolean;
  };
  if (!r.ok)
    throw Error(data?.message || "Couldn’t complete that action. Try again.");
  return data;
}

export function useInfo() {
  const [info, set] = useState<Info>(),
    [msg, say] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    const reload = () =>
      control()
        .then(set)
        .catch((e) => say(e.message));
    void reload();
    window.addEventListener("sync-health", reload);
    return () => window.removeEventListener("sync-health", reload);
  }, []);
  async function update(body: object, success: string) {
    wait(true);
    say("");
    try {
      const x = await control(body);
      if (!x.deleted) set(x);
      say(success);
      return true;
    } catch (e) {
      say((e as Error).message);
      return false;
    } finally {
      wait(false);
    }
  }
  return { info, update, msg, say, busy };
}
