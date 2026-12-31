import { portalStatus } from "./popup-status.js";
import { themeName, themeLogo } from "./themes.js";

const $ = (id) => document.getElementById(id);
const sources = ["Avenue", "Mosaic", "ChildsMath"];
let busy = false;
let lastRender = "";
function render(state) {
  const verified = state.pairingStatus === "verified";
  const pairedLocally = state.pairedLocally === true;
  // Defense in depth: a stale or pre-upgrade worker response is not proof.
  if (!verified)
    state = {
      pairedLocally,
      pairingStatus: state.pairingStatus || "unverified",
      automatic: state.automatic,
      follow: state.follow,
      enabledSources: state.enabledSources,
      running: state.running,
    };
  // Polling should not reset an expanded receipt or move keyboard focus.
  const signature = JSON.stringify(state);
  if (signature === lastRender) return;
  lastRender = signature;
  const paired = verified && !!state.handle;
  const theme = themeName(paired ? state.theme : undefined);
  if (document.documentElement.dataset.theme !== theme) {
    document.documentElement.dataset.theme = theme;
    document.querySelector(".logo").src = themeLogo(theme);
  }
  $("account").textContent = paired
    ? "Paired with @" + state.handle
    : pairedLocally
      ? "Pairing not verified"
      : "Not connected";
  $("connect").hidden = pairedLocally;
  $("sync").hidden = !pairedLocally;
  $("options").hidden = false;
  $("disconnect").hidden = !pairedLocally;
  $("automatic").checked = !!state.automatic;
  $("follow").checked = state.follow !== false;
  $("message").textContent =
    (!/^Connection test complete\./.test(state.message || "") &&
      state.message) ||
    (paired
      ? "Ready to sync."
      : {
          revoked: "Pairing revoked. Connect again to resume.",
          signed_out: "Sign into the paired Lock In account.",
          offline:
            "Lock In unavailable. Pairing retained; retry when connected.",
          incompatible: "Update the extension and verify the website origin.",
          unverified: "Verifying the current Lock In session…",
          disconnected: "Connect your planner to begin.",
        }[state.pairingStatus] || "Connect your planner to begin.");
  $("review").hidden =
    !paired ||
    !state.results?.some(
      (r) =>
        !r.diagnostic && r.pending !== undefined && r.outcome === "partial",
    );
  const expanded = new Set(
    [...$("statuses").querySelectorAll("details[open]")].map(
      (el) => el.dataset.source,
    ),
  );
  $("statuses").replaceChildren(
    ...sources.map((source) => {
      const result = portalStatus(state, source);
      const row = document.createElement("div");
      row.className = "portal";
      const title = document.createElement("div");
      title.className = "portal-title";
      title.textContent = source;
      const status = document.createElement("div");
      status.className = "portal-state " + result.tone;
      status.textContent = result.label;
      const summary = document.createElement("div");
      summary.className = "portal-summary";
      summary.textContent = result.summary;
      const button = document.createElement("button");
      button.textContent = "Open";
      button.setAttribute("aria-label", "Open " + source);
      button.onclick = () => send({ type: "open", source });
      const label = document.createElement("label");
      const enabled = document.createElement("input");
      enabled.type = "checkbox";
      enabled.checked = state.enabledSources?.[source] !== false;
      enabled.disabled = false;
      enabled.setAttribute("aria-label", "Enable " + source + " sync");
      enabled.onchange = () =>
        send({
          type: "settings",
          automatic: $("automatic").checked,
          follow: $("follow").checked,
          enabledSources: {
            ...state.enabledSources,
            [source]: enabled.checked,
          },
        });
      label.append(enabled, document.createTextNode(" Sync enabled"));
      row.append(title, status, button, summary, label);
      if (result.detail) {
        const details = document.createElement("details");
        details.dataset.source = source;
        details.open = expanded.has(source);
        const heading = document.createElement("summary");
        heading.textContent = "Sync details";
        const body = document.createElement("p");
        body.className = "portal-summary";
        body.textContent = result.detail;
        details.append(heading, body);
        row.append(details);
      }
      return row;
    }),
  );
  $("sync").disabled = !!state.running;
  $("sync").classList.toggle("scanning", !!state.running);
  $("sync-label").textContent = state.running ? "Syncing…" : "Sync now";
}
async function send(msg) {
  if (busy) return;
  busy = true;
  for (const id of ["connect", "sync", "disconnect"]) $(id).disabled = true;
  if (msg.type === "sync") $("message").textContent = "Checking portal pages…";
  try {
    const state = await chrome.runtime.sendMessage(msg);
    // Force a render after changing local button state.
    lastRender = "";
    render(state);
  } catch {
    render({ pairingStatus: "unverified" });
    $("message").textContent =
      "Could not contact the extension. Reopen the popup.";
    $("sync").disabled = false;
  } finally {
    busy = false;
    for (const id of ["connect", "disconnect"]) $(id).disabled = false;
  }
}
$("connect").onclick = () => send({ type: "pair" });
$("sync").onclick = () => send({ type: "sync" });
$("disconnect").onclick = () => send({ type: "disconnect" });
for (const id of ["automatic", "follow"])
  $(id).onchange = () =>
    send({
      type: "settings",
      automatic: $("automatic").checked,
      follow: $("follow").checked,
    });
void send({ type: "state", verify: "force" });
// Refresh from saved profile on open; the state poll picks up the cache.
const refreshTheme = () =>
  chrome.runtime.sendMessage({ type: "theme" }).catch(() => {});
void refreshTheme();
setInterval(refreshTheme, 30_000);
setInterval(async () => {
  if (!busy) {
    try {
      render(await chrome.runtime.sendMessage({ type: "state", verify: true }));
    } catch {
      render({ pairingStatus: "unverified" });
    }
  }
}, 1000);
