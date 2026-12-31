import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { useFriends } from "@/app/social/use-friends";
import { original } from "@/app/profile/appearance";
import { bindAccount } from "@/app/client";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const requests: string[] = [];
let resume: (() => void) | null = null;
let hold = false;
const state = {
  me: {
    handle: "fixture",
    appearance: original,
    live: false,
    bio: "",
    share: false,
    ranked: false,
    level: 1,
    weekly: null,
    awards: {},
  },
  friends: [],
  incoming: [],
  outgoing: [],
  blocked: [],
  incomingCount: 0,
  invites: 0,
  nextCursor: null,
};
bindAccount("fixture", "fixture");
window.fetch = async (input) => {
  requests.push(String(input));
  if (hold)
    await new Promise<void>((resolve) => {
      resume = resolve;
    });
  return Response.json(state);
};
const mounted: { controller?: ReturnType<typeof useFriends> } = {};
function Fixture({ status, active }: { status: string; active: boolean }) {
  const social = useFriends(status, "fixture", active);
  useEffect(() => {
    mounted.controller = social;
  }, [social]);
  return null;
}
const root = createRoot(document.getElementById("root")!);
const render = async (status: string, active: boolean) => {
  root.render(<Fixture status={status} active={active} />);
  await sleep(60);
};
const full = () => requests.filter((url) => url.includes("cursor=")).length;
const summary = () =>
  requests.filter((url) => url.includes("summary=1")).length;
function verify(condition: unknown, label: string) {
  if (!condition) throw Error(label + ": " + JSON.stringify(requests));
}
void (async () => {
  try {
    await render("ready", false);
    verify(full() === 0 && summary() > 0, "overview uses only summary");
    await render("saving", false);
    await render("ready", false);
    verify(full() === 0, "save on overview does not fetch roster");
    await render("ready", true);
    verify(full() === 1, "social navigation fetches roster");
    await render("saving", true);
    await render("ready", true);
    verify(full() === 1, "save while friends open does not fetch roster");
    hold = true;
    const before = summary();
    const controller = mounted.controller;
    if (!controller) throw Error("Social controller did not mount");
    const results = [
      controller.refreshSummary(),
      controller.refreshSummary(),
      controller.refreshSummary(),
    ];
    verify(summary() === before + 1, "concurrent refreshes coalesce");
    hold = false;
    (resume as (() => void) | null)?.();
    await Promise.all(results);
    document.getElementById("result")!.textContent = "PASS";
  } catch (e) {
    document.getElementById("result")!.textContent = String(e);
  } finally {
    root.unmount();
  }
})();
