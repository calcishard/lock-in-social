import { observationKey, observedMetadata } from "./record-contract.js";
import { courseCandidates, courseNumberPattern } from "./course-code.js";
import {
  sources,
  parsePage,
  discoverPage,
  navigationTargets,
  course,
  termConfirmed,
} from "./parser.js";
import { collectVisible } from "./collector.js";
import { siteRequest } from "./site-bridge.js";
import { validTheme, themeIcons } from "./themes.js";

import { makeBatches } from "./batches.js";
import { SITE } from "./site-config.js";
import { COMPANION_PROTOCOL, COMPANION_CONTRACT } from "./release-contract.js";
import { releaseMatches, publicPopupState } from "./pairing-status.js";
const hosts = {
  Avenue: ["avenue.cllmcmaster.ca", "avenue.mcmaster.ca"],
  Mosaic: [
    "csprd.mcmaster.ca",
    "mosaic.mcmaster.ca",
    "mytimetable.mcmaster.ca",
    "timetabletooutlook.mcmaster.ca",
  ],
  ChildsMath: ["www.childsmath.ca", "childsmath.ca"],
};
const entries = {
  Avenue: "https://avenue.cllmcmaster.ca/d2l/home",
  Mosaic: "https://timetabletooutlook.mcmaster.ca",
  ChildsMath: "https://www.childsmath.ca/childsa/forms/main_intro.php",
};
const intervals = { Avenue: 30, Mosaic: 1440, ChildsMath: 60 };
const ALARM = "lock-in-companion";
let running = false;
let generation = 0;
let activeManual = false;
let authorizeNavigation;
let verification = { status: "unverified", handle: "", device: "", at: 0 };
let verifying;
function markVerification(saved, status) {
  verification = {
    status,
    handle: saved.handle,
    device: saved.device,
    at: Date.now(),
  };
}
async function popupState() {
  const state = await get();
  return publicPopupState(state, verification, running);
}
async function verifyPopup(force = false) {
  const saved = await get();
  if (!saved.handle || !saved.device) return;
  if (verifying) return verifying;
  if (
    !force &&
    verification.handle === saved.handle &&
    verification.device === saved.device &&
    Date.now() - verification.at < 10000
  )
    return;
  // Only the Lock In session is contacted; never open university portals to
  // show a popup. When the website is closed, temporarily open it for proof.
  markVerification(saved, "unverified");
  verifying = (async () => {
    let connection;
    try {
      connection = await siteTab("sync");
      await checkedPairing(connection.tab, saved);
    } catch {
      // checkedPairing records the reason, including a revoked pairing.
      if (verification.status === "unverified")
        markVerification(saved, "offline");
    } finally {
      if (connection?.temporary && connection.id)
        await closeTemporary(connection.id);
    }
  })().finally(() => {
    verifying = undefined;
  });
  return verifying;
}
const ownedTabs = new Set();
const get = async () =>
  await chrome.storage.local.get([
    "handle",
    "device",
    "automatic",
    "automaticConsent",
    "follow",
    "results",
    "last",
    "message",
    "remembered",
    "activeSource",
    "theme",
    "scope",
    "pendingBatches",
    "rejectedScans",
    "scanOffsets",
    "configVersion",
    "enabledSources",
    "lastAttempt",
    "nextRetry",
    "temporaryPortalTabs",
  ]);
const set = async (values) => chrome.storage.local.set(values);
const optedIn = (s) => s.automatic === true && s.automaticConsent === true;
const revoked = (res) =>
  res?.status === 403 && res.payload?.code === "PAIRING_REVOKED";
async function clearPairing(message, expected, status = "disconnected") {
  const live = await get();
  if (
    expected &&
    (live.device !== expected.device || live.handle !== expected.handle)
  )
    return;
  generation++;
  markVerification(live, status);
  await chrome.alarms.clear(ALARM);
  await recoverTemporary();
  await chrome.storage.local.remove([
    "handle",
    "device",
    "results",
    "last",
    "remembered",
    "theme",
    "scope",
    "pendingBatches",
    "rejectedScans",
    "scanOffsets",
    "configVersion",
    "enabledSources",
    "lastAttempt",
    "nextRetry",
    "temporaryPortalTabs",
    "activeSource",
    "automaticConsent",
  ]);
  await set({ automatic: false, message });
  await setToolbarTheme("Sakura");
}
async function checkedPairing(tab, saved, authorize = false, scan = {}) {
  const response = await bridge(
    tab,
    "get",
    { device: saved.device, authorize, ...scan },
    saved.handle,
  ).catch(() => ({ ok: false, status: 0 }));
  if (revoked(response)) {
    await clearPairing(
      "Pairing revoked in Lock In. Connect again to resume.",
      saved,
      "revoked",
    );
    throw Error("Pairing revoked in Lock In. Connect again to resume.");
  }
  const live = await get();
  if (live.handle !== saved.handle || live.device !== saved.device)
    throw Error("Pairing changed. Reconnect in Lock In.");
  if (
    response.status === 426 ||
    (response.ok && !releaseMatches(response.payload, SITE))
  ) {
    markVerification(saved, "incompatible");
    throw Error("Update Lock In Companion and verify the website origin.");
  }
  if (!response.ok || response.payload?.handle !== saved.handle) {
    const signedOut = response.status === 401 || response.ok;
    markVerification(saved, signedOut ? "signed_out" : "offline");
    throw Error(
      signedOut
        ? "Sign into the paired Lock In account. Portal checks paused."
        : "Lock In unavailable. Pairing retained; retry when connected.",
    );
  }
  markVerification(saved, "verified");
  return response.payload;
}

// Chrome alarms may disappear after a restart or extension update. Preserve
// an existing timer rather than postponing its next check every time we pair.
async function ensureAlarm(automatic) {
  if (!automatic) {
    await chrome.alarms.clear(ALARM);
    return;
  }
  const alarm = await chrome.alarms.get(ALARM);
  if (alarm?.periodInMinutes !== 30)
    await chrome.alarms.create(ALARM, { periodInMinutes: 30 });
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// A discarded/loading tab or a stalled fetch must never block another portal.
async function bounded(task, ms = 8000) {
  let timer;
  try {
    return await Promise.race([
      task,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(Error("Page or connection timed out")),
          ms,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function origin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}
function sourceFor(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return "";
    return sources.find((s) => hosts[s].includes(u.hostname)) || "";
  } catch {
    return "";
  }
}
async function tabComplete(id, timeout = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const tab = await chrome.tabs.get(id).catch(() => null);
    if (!tab) return null;
    if (tab.status === "complete") return tab;
    await delay(300);
  }
  return chrome.tabs.get(id).catch(() => null);
}
async function siteTab(mode) {
  const tabs = await chrome.tabs.query({ url: SITE + "/*" });
  const existing = tabs.find((t) => t.id && origin(t.url) === SITE);
  if (existing) return { tab: existing, temporary: false };
  const tab = await chrome.tabs.create({ url: SITE, active: mode === "pair" });
  if (mode !== "pair") {
    ownedTabs.add(tab.id);
    await trackTemp(tab.id, SITE);
  }
  return {
    tab: await tabComplete(tab.id),
    temporary: mode !== "pair",
    id: tab.id,
  };
}
async function bridge(tab, action, payload, handle) {
  if (!tab?.id || origin(tab.url) !== SITE) return { ok: false, status: 0 };
  const [res] = await bounded(
    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: siteRequest,
      args: [
        action,
        {
          ...payload,
          ...(action === "appearance"
            ? {}
            : { contract: COMPANION_CONTRACT, origin: SITE }),
        },
        handle || "",
      ],
    }),
    12000,
  );
  return res?.result || { ok: false, status: 0 };
}
// Theme reads reuse the signed-in Site session and the paired account header.
async function setToolbarTheme(theme) {
  await chrome.action?.setIcon({ path: themeIcons(theme) }).catch(() => {});
}
async function refreshTheme(tab, paired) {
  const saved = paired || (await get());
  if (!saved.handle || !saved.device) return;
  if (!tab) {
    const tabs = await chrome.tabs.query({ url: SITE + "/*" });
    tab = tabs.find((t) => t.id && origin(t.url) === SITE);
  }
  if (!tab) return; // Keep the last known theme when the Site is closed.
  let info;
  if (!running) {
    try {
      info = { ok: true, payload: await checkedPairing(tab, saved) };
      if (optedIn(await get())) await ensureAlarm(true);
    } catch {
      return;
    }
  }
  const result = await bridge(tab, "appearance", null, saved.handle).catch(
    () => null,
  );
  const current = await get();
  if (current.handle !== saved.handle || current.device !== saved.device)
    return;
  if (result?.status === 401) {
    markVerification(saved, "signed_out");
    return;
  }
  if (result?.ok && validTheme(result.payload?.theme)) {
    if (current.theme !== result.payload.theme)
      await set({ theme: result.payload.theme });
    await setToolbarTheme(result.payload.theme);
  }
  if (!running) {
    if (
      info?.ok &&
      info.payload?.handle === saved.handle &&
      saved.scope ===
        saved.handle + ":" + saved.device + ":" + info.payload.semesterId &&
      Array.isArray(info.payload.receipts)
    ) {
      const latest = await get();
      if (latest.handle === saved.handle && latest.device === saved.device)
        await set({
          results: [
            ...(latest.results || []).filter(
              (r) => latest.rejectedScans?.[r.source],
            ),
            ...info.payload.receipts
              .filter((r) => !latest.rejectedScans?.[r.source])
              .map((r) => ({
                ...latest.results?.find((x) => x.source === r.source),
                ...r,
                pending: r.pending,
                incomplete: r.coverage?.complete === false,
              })),
          ],
        });
    }
  }
}
async function pair() {
  const state = await get();
  const { tab } = await siteTab("pair");
  const info = await bridge(tab, "get", null, "").catch(() => ({ ok: false }));
  if (info.status === 426 || (info.ok && !releaseMatches(info.payload, SITE))) {
    markVerification(state, "incompatible");
    throw Error("Update Lock In Companion and verify the website origin.");
  }
  if (!info.ok || !info.payload?.handle) {
    markVerification(state, info.status === 401 ? "signed_out" : "offline");
    throw Error(
      "Sign into Lock In Social and complete your planner setup, then click Connect again.",
    );
  }
  if (
    !info.payload.start ||
    !info.payload.finish ||
    (!info.payload.courses?.length && !info.payload.discover)
  )
    throw Error("Save your semester dates in Lock In first.");
  if (state.handle && state.handle !== info.payload.handle)
    throw Error("Disconnect the existing paired account first.");
  const device = state.device || crypto.randomUUID();
  const res = await bridge(tab, "pair", { device }, info.payload.handle);
  if (!res.ok || !releaseMatches(res.payload, SITE))
    throw Error("Could not pair this browser. Sign into Lock In and retry.");
  await set({
    handle: info.payload.handle,
    device,
    automatic: optedIn(state),
    message:
      "Connected. Open your university portal pages and select Sync now.",
  });
  markVerification({ handle: info.payload.handle, device }, "verified");
  await ensureAlarm(optedIn(state));
  await refreshTheme(tab).catch(() => {});
  return await get();
}
async function readTab(tab, source, expandMenu = false, semesterStart = "") {
  if (!tab?.id || sourceFor(tab.url) !== source)
    return { status: "unavailable" };
  try {
    const results = await bounded(
      chrome.scripting
        .executeScript({
          target: {
            tabId: tab.id,
            ...(source === "Mosaic" ? { allFrames: true } : {}),
          },
          func: collectVisible,
          args: [source, expandMenu, semesterStart, courseNumberPattern],
        })
        .catch(() =>
          source === "Mosaic"
            ? chrome.scripting.executeScript({
                target: { tabId: tab.id },
                func: collectVisible,
                args: [source, expandMenu, semesterStart, courseNumberPattern],
              })
            : [],
        ),
      expandMenu ? (source === "Avenue" ? 20000 : 12000) : 6000,
    );
    const usable = results.map((r) => r.result).filter(Boolean);
    const page = usable.find(
      (p) => p.status === "visible" && (p.tables?.length || p.grid?.length),
    ) ||
      usable.find((p) => p.status === "visible") ||
      usable[0] || { status: "unavailable" };
    return { ...page, revisit: revisitUrl(tab.url, source, page) };
  } catch {
    return { status: "unavailable" };
  }
}
// Only remember previously displayed, recognized listing pages with public
// numeric resource IDs; never retain session URLs, login URLs, or assessment URLs.
function revisitUrl(url, source, page) {
  if (page.status !== "visible" || sourceFor(url) !== source) return "";
  try {
    const u = new URL(url);
    if (
      u.username ||
      u.password ||
      u.port ||
      u.hash ||
      [...u.searchParams].some(
        ([k, v]) =>
          !/^(ou|id|page|assign|isprv)$/i.test(k) || !/^\d{1,12}$/.test(v),
      )
    )
      return "";
    const title = [page.title, ...(page.headings || [])].join(" ");
    if (
      source === "Avenue" &&
      !/^\/d2l\/(?:home(?:\/\d+)?\/?|le\/content\/\d+\/Home|le\/lessons\/\d+(?:\/units\/\d+)?\/?|lms\/dropbox\/(?:user\/folders_list|dropbox)\.d2l|lms\/quizzing\/(?:user\/quizzes_list|quizzing)\.d2l)$/i.test(
        u.pathname,
      )
    )
      return "";
    if (
      source === "Mosaic" &&
      (u.hostname !== "timetabletooutlook.mcmaster.ca" ||
        u.search ||
        !page.tables?.length)
    )
      return "";
    if (
      source === "ChildsMath" &&
      (!/important dates|assignment list|course list|my courses/i.test(title) ||
        !/\/(?:important_?dates|assignment_?list|assignments|course_?list|student_?courses)\.php$/i.test(
          u.pathname,
        ))
    )
      return "";
    return u.href;
  } catch {
    return "";
  }
}
// Only tabs created by this worker are eligible for cleanup. Never reload,
// move, or close a tab that the student opened.
let tempUpdates = Promise.resolve();
function trackTemp(id, url) {
  const operation = tempUpdates.then(async () => {
    const state = await get();
    const tabs = { ...state.temporaryPortalTabs };
    if (url) tabs[id] = url;
    else delete tabs[id];
    await set({ temporaryPortalTabs: tabs });
  });
  tempUpdates = operation.catch(() => {});
  return operation;
}
async function openTemporary(url) {
  const authorize = authorizeNavigation;
  await authorize?.();
  const tab = await chrome.tabs.create({ url, active: false });
  ownedTabs.add(tab.id);
  await trackTemp(tab.id, url);
  // Revocation can arrive while Chrome is creating a tab.
  try {
    await authorize?.();
  } catch (e) {
    await closeTemporary(tab.id);
    throw e;
  }
  return tab;
}
async function closeTemporary(id) {
  const tab = await chrome.tabs.get(id).catch(() => null);
  const saved = (await get()).temporaryPortalTabs?.[id];
  if (
    tab &&
    tab.active === false &&
    (ownedTabs.has(id) || (saved && tab.url === saved))
  )
    await chrome.tabs.remove(id).catch(() => {});
  ownedTabs.delete(id);
  await trackTemp(id, "");
}
async function recoverTemporary() {
  const state = await get();
  for (const [id, url] of Object.entries(state.temporaryPortalTabs || {})) {
    if (sourceFor(url) || origin(url) === SITE)
      await closeTemporary(Number(id));
    else await trackTemp(id, "");
  }
}
async function revisit(urls, source, seen, deadline, cancelled) {
  const pages = [];
  const targets = urls.filter(
    (url) => !seen.has(url) && sourceFor(url) === source,
  );
  if (targets.length > 16)
    pages.push({
      status: "unavailable",
      failure: "scan_limit",
      coverageReasons: ["revisit navigation cap"],
    });
  for (const url of targets.slice(0, 16)) {
    if (cancelled() || Date.now() >= deadline) {
      pages.push({
        status: "unavailable",
        failure: "scan_limit",
        coverageReasons: ["revisit interrupted"],
      });
      break;
    }
    const created = await openTemporary(url);
    try {
      const tab = await tabComplete(created.id);
      if (sourceFor(tab?.url) !== source) {
        pages.push({
          status: /login|signin|auth/i.test(tab?.url || "")
            ? "sign_in"
            : "unavailable",
        });
        continue;
      }
      const page = await readTab(tab, source, true);
      if (page.status === "visible") seen.add(url);
      pages.push(page);
    } finally {
      await closeTemporary(created.id);
    }
  }
  return pages;
}
// Brightspace's ordinary Assignments and Quizzes pages use the enrolled
// course's numeric ID. The paths below are the same student-facing menu
// destinations observed on the live portal, not API endpoints or attempts.
// Use only course IDs from term-confirmed, visible roster cards.
// The numeric org ID ties ordinary navigation links to the enrolled shell.
function avenueOrg(href) {
  try {
    const u = new URL(href);
    if (sourceFor(u.href) !== "Avenue" || u.hash) return "";
    const id =
      u.pathname.match(/^\/d2l\/home\/(\d{1,12})\/?$/)?.[1] ||
      u.pathname.match(
        /^\/d2l\/le\/(?:content|lessons)\/(\d{1,12})(?:\/|$)/,
      )?.[1] ||
      (/^\/d2l\/lms\/(?:dropbox|quizzing)\//i.test(u.pathname)
        ? u.searchParams.get("ou")
        : "");
    return id && /^\d{1,12}$/.test(id) ? u.origin + "/" + id : "";
  } catch {
    return "";
  }
}
function avenueRosterCourses(pages, cfg) {
  const result = new Map();
  for (const page of pages) {
    if (page.pageKind !== "roster" || page.status !== "visible") continue;
    for (const item of navigationTargets(page, cfg, "Avenue")) {
      if (!item.courseHome) continue;
      const confirmed = termConfirmed(item.title, cfg);
      if (
        confirmed !== true &&
        !(
          confirmed === null &&
          termConfirmed(page.selectedTerm || "", cfg) === true
        )
      )
        continue;
      const c = course(item.title, cfg),
        org = avenueOrg(item.href);
      if (
        !c ||
        !org ||
        !/^\/d2l\/home\/\d+\/?$/.test(new URL(item.href).pathname) ||
        new URL(item.href).search
      )
        continue;
      if (result.has(org) && result.get(org) !== c) result.set(org, null);
      else result.set(org, c);
    }
  }
  return result;
}
export function avenueDateTargets(pages, cfg) {
  const result = [];
  for (const [org, c] of avenueRosterCourses(pages, cfg)) {
    if (!c) continue;
    const u = new URL(org),
      id = u.pathname.slice(1);
    for (const path of [
      "/d2l/lms/dropbox/dropbox.d2l",
      "/d2l/lms/quizzing/quizzing.d2l",
    ]) {
      result.push({
        href: u.origin + path + "?ou=" + id,
        depth: 2,
        dateList: true,
        expectedCourse: c,
      });
    }
  }
  return result;
}

// ChildsMath remembers a course selection in the portal's session. Reuse a
// single temporary tab for the selected course and its linked information.
// Do not change any of the user's own open tabs or use assignment/marks links.
async function followChildsMath(pages, cfg, deadline, cancelled) {
  const roster = pages.filter(
    (p) => p.status === "visible" && p.pageKind === "roster",
  );
  const targets = [
    ...new Map(
      roster
        .flatMap((p) => navigationTargets(p, cfg, "ChildsMath"))
        .filter((x) => x.courseHome)
        .map((x) => [x.href, x]),
    ).values(),
  ];
  let visits = 0,
    attempted = 0;
  const offset = (cfg.scanOffset || 0) % Math.max(1, targets.length);
  const rotated = [...targets.slice(offset), ...targets.slice(0, offset)];
  for (const target of rotated) {
    if (cancelled() || Date.now() >= deadline) {
      pages.push({ status: "unavailable", failure: "scan_limit" });
      break;
    }
    attempted++;
    const expected = course(target.title, cfg);
    if (!expected) continue;
    const created = await openTemporary(target.href);
    visits++;
    try {
      let tab = await tabComplete(created.id);
      let page = await readTab(tab, "ChildsMath");
      const matches = (p) =>
        p.status === "visible" &&
        course([p.title, ...(p.headings || [])].join(" "), cfg) === expected &&
        termConfirmed([p.title, ...(p.headings || [])].join(" "), cfg) === true;
      if (
        !matches(page) ||
        !page.navigation?.some((x) => x.dateList || !x.courseHome)
      ) {
        await delay(400);
        tab = await tabComplete(created.id, 2500);
        page = await readTab(tab, "ChildsMath", true);
      }
      const context = [page.title, ...(page.headings || [])].join(" ");
      const labelled = course(context, cfg);
      const candidates = courseCandidates(context);
      const exactAdmin =
        page.status === "visible" &&
        page.pageKind === "course" &&
        tab?.url === target.href &&
        (labelled === expected ||
          (!labelled &&
            !candidates.length &&
            termConfirmed(target.title, cfg) === true)) &&
        termConfirmed(context, cfg) !== false;
      if (!matches(page) && !exactAdmin) {
        pages.push({
          status: "unavailable",
          attemptedCourse: true,
          failure: "course_mismatch",
        });
        continue;
      }
      page = { ...page, verifiedCourse: expected };
      pages.push(page);
      const followed = new Set();
      const links = [];
      let navigationComplete = false;
      for (let n = 0; n < 8 && !cancelled() && Date.now() < deadline; n++) {
        // The collector only exposes the ordinary Course Information and
        // Important Dates navigation links. Prioritize the latter if present.
        links.push(
          ...navigationTargets(page, cfg, "ChildsMath").filter(
            (x) => !x.courseHome,
          ),
        );
        const link = links
          .filter(
            (x) =>
              !x.courseHome &&
              !followed.has(x.href) &&
              /^Course Information$|^Important Dates$/i.test(x.title) &&
              new URL(x.href).pathname
                .toLowerCase()
                .startsWith(
                  new URL(target.href).pathname
                    .toLowerCase()
                    .replace(/student_admin\.php$/, ""),
                ),
          )
          .sort(
            (a, b) =>
              Number(/^Important Dates$/i.test(b.title)) -
              Number(/^Important Dates$/i.test(a.title)),
          )[0];
        if (!link) {
          navigationComplete = true;
          break;
        }
        followed.add(link.href);
        // Preserve tab context (the original code opened a new tab here).
        // The URL is an observed portal link, not an inferred endpoint.
        await authorizeNavigation?.();
        if (
          (await chrome.tabs.get(created.id).catch(() => null))?.active !==
          false
        )
          break;
        await trackTemp(created.id, link.href);
        await chrome.tabs.update(created.id, { url: link.href });
        visits++;
        tab = await tabComplete(created.id);
        page = await readTab(tab, "ChildsMath", true);
        if (
          !matches(page) ||
          page.pageKind !== "dates" ||
          !page.datedLines?.length
        ) {
          await delay(500);
          page = await readTab(
            await tabComplete(created.id, 2500),
            "ChildsMath",
            true,
          );
        }
        if (!matches(page) || page.pageKind !== "dates") {
          pages.push({
            status: "unavailable",
            attemptedDateList: true,
            failure: "course_mismatch",
          });
          break;
        }
        pages.push({
          ...page,
          verifiedCourse: expected,
          attemptedDateList: true,
        });
      }
      if (!navigationComplete)
        pages.push({
          status: "unavailable",
          failure: "scan_limit",
          coverageReasons: ["ChildsMath navigation incomplete"],
        });
    } finally {
      await closeTemporary(created.id);
    }
  }
  cfg.scanProgress = {
    eligible: targets.length,
    attempted,
    remaining: targets.length - attempted,
    nextOffset: (offset + Math.max(1, attempted)) % Math.max(1, targets.length),
  };
  return visits;
}

// Prioritize dates over content pages and course-home menu rendering.
export async function followPortal(
  pages,
  cfg,
  source,
  seen,
  deadline,
  cancelled = () => false,
) {
  if (source === "ChildsMath")
    return followChildsMath(pages, cfg, deadline, cancelled);
  const queue = avenueDateTargets(pages, cfg);
  const roster = avenueRosterCourses(pages, cfg);
  // A course shell can expose no menu links in a background tab. The classic
  // Content entry is a normal student-facing destination; Brightspace routes
  // modern shells from this entry to their Lessons view.
  for (const [org, expectedCourse] of roster) {
    if (!expectedCourse) continue;
    const u = new URL(org);
    queue.push({
      href: u.origin + "/d2l/le/content/" + u.pathname.slice(1) + "/Home",
      depth: 1,
      expectedCourse,
      materialList: true,
    });
  }
  const matchingTitle = (page, expected) => {
    if (page.status !== "visible" || termConfirmed(page.title, cfg) === false)
      return false;
    const labelled = course(page.title, cfg);
    // Assessment lists must identify their course. Generic content titles
    // are safe only when the verified roster ID matches the landing page.
    if (page.pageKind === "dates" || page.pageKind === "course")
      return labelled === expected;
    return (
      page.pageKind === "content" &&
      (labelled === expected ||
        (!labelled && !courseCandidates(page.title).length))
    );
  };
  for (const p of pages) {
    const expected = roster.get(avenueOrg(p.revisit));
    if (expected && matchingTitle(p, expected)) p.verifiedCourse = expected;
  }
  function enqueue(page, depth) {
    if (page.status !== "visible" || depth >= 2) return;
    const targets = navigationTargets(page, cfg, source);
    const next = targets.map((item) => ({
      href: item.href,
      depth: depth + 1,
      dateList: item.dateList || /\/lms\//i.test(item.href),
      expectedCourse: roster.get(avenueOrg(item.href)) || undefined,
    }));
    // Existing ordinary links supplement the roster-derived requests.
    queue.push(
      ...next.filter((x) => x.dateList),
      ...next.filter((x) => !x.dateList),
    );
  }
  for (const page of pages) enqueue(page, 0);
  const initialSize = queue.length;
  const offset = (cfg.scanOffset || 0) % Math.max(1, initialSize);
  queue.push(...queue.splice(0, offset));
  let visits = 0;
  const coveredContent = new Set(
    pages
      .filter(
        (p) =>
          p.pageKind === "content" &&
          p.verifiedCourse &&
          p.materials?.length &&
          !p.coverageReasons?.length,
      )
      .map((p) => avenueOrg(p.revisit)),
  );
  const cap = 48;
  const concurrency = 3;
  async function visit(next) {
    if (cancelled()) return;
    const expectedOrg = avenueOrg(next.href);
    if (
      /\/d2l\/le\/(?:content|lessons)\//i.test(next.href) &&
      coveredContent.has(expectedOrg)
    )
      return;
    const created = await openTemporary(next.href);
    try {
      const tab = await tabComplete(created.id);
      if (
        sourceFor(tab?.url) !== source ||
        (next.expectedCourse && avenueOrg(tab?.url) !== avenueOrg(next.href))
      ) {
        pages.push({
          status: "unavailable",
          attemptedDateList: !!next.dateList,
          attemptedMaterialList: !!next.materialList,
          failure: "redirect",
        });
        return;
      }
      let page = await readTab(tab, source, true);
      const correct = (p) =>
        p.status === "visible" &&
        (!next.expectedCourse || matchingTitle(p, next.expectedCourse)) &&
        (!next.materialList || p.pageKind === "content") &&
        (!next.dateList || p.pageKind === "dates");
      const ready = (p) =>
        correct(p) &&
        (p.pageKind === "course"
          ? p.navigation?.some((x) => !x.courseHome)
          : p.pageKind === "dates"
            ? p.datedLines?.length || p.tables?.length || p.cards?.length
            : p.pageKind === "content"
              ? p.materials?.length || p.tables?.length
              : p.navigation?.length || p.tables?.length);
      if (!ready(page) && page.status !== "sign_in" && Date.now() < deadline) {
        await delay(800);
        page = await readTab(await tabComplete(created.id, 2500), source, true);
      }
      const actual = await chrome.tabs.get(created.id).catch(() => null);
      if (
        next.materialList &&
        (!correct(page) || !page.materials?.length) &&
        /\/le\/content\//i.test(next.href) &&
        !/\/le\/lessons\//i.test(actual?.url || "")
      ) {
        const org = avenueOrg(next.href);
        if (org) {
          const u = new URL(org);
          queue.push({
            ...next,
            href: u.origin + "/d2l/le/lessons/" + u.pathname.slice(1),
          });
        }
      }
      if (
        next.expectedCourse &&
        (!correct(page) || avenueOrg(actual?.url) !== avenueOrg(next.href))
      ) {
        pages.push({
          status: "unavailable",
          attemptedDateList: !!next.dateList,
          attemptedMaterialList: !!next.materialList,
          failure: "course_mismatch",
        });
        return;
      }
      const confirmedPage = {
        ...page,
        attemptedDateList: !!next.dateList,
        attemptedMaterialList: !!next.materialList,
        ...(next.expectedCourse ? { verifiedCourse: next.expectedCourse } : {}),
      };
      if (
        confirmedPage.pageKind === "content" &&
        confirmedPage.verifiedCourse &&
        confirmedPage.materials?.length &&
        !confirmedPage.coverageReasons?.length
      ) {
        coveredContent.add(expectedOrg);
      }
      pages.push(confirmedPage);
      enqueue(confirmedPage, next.depth);
    } finally {
      await closeTemporary(created.id);
    }
  }
  // Equivalent menu aliases and direct student listing URLs refer to the same
  // course/list. Never open both just because their URL spelling differs.
  function visitKey(href) {
    try {
      const u = new URL(href),
        match = u.pathname.match(/^\/d2l\/lms\/(dropbox|quizzing)\//i);
      if (match && u.searchParams.has("ou"))
        return u.origin + "/" + match[1] + "/" + u.searchParams.get("ou");
    } catch {}
    return href;
  }
  const visited = new Set([...seen].map(visitKey));
  while (
    queue.length &&
    visits < cap &&
    !cancelled() &&
    Date.now() < deadline
  ) {
    const batch = [];
    while (queue.length && batch.length < concurrency && visits < cap) {
      const next = queue.shift(),
        key = visitKey(next.href);
      if (visited.has(key) || sourceFor(next.href) !== source) continue;
      visited.add(key);
      visits++;
      batch.push(next);
    }
    const settled = await Promise.allSettled(batch.map(visit));
    settled.forEach((result, i) => {
      if (result.status === "rejected")
        pages.push({
          status: "unavailable",
          attemptedDateList: !!batch[i].dateList,
          attemptedMaterialList: !!batch[i].materialList,
          failure: "navigation_failed",
        });
    });
  }
  const remaining = new Set(
    queue
      .filter((next) => !visited.has(visitKey(next.href)))
      .map((next) => visitKey(next.href)),
  ).size;
  if (remaining)
    pages.push({
      status: "unavailable",
      failure: "scan_limit",
      coverageReasons: [
        visits >= cap
          ? "Avenue navigation cap"
          : "Avenue navigation interrupted",
      ],
    });
  cfg.scanProgress = {
    eligible: visits + remaining,
    attempted: visits,
    remaining,
    nextOffset: (offset + Math.max(1, visits)) % Math.max(1, initialSize),
  };
  return visits;
}
function combine(pages, cfg, source) {
  const visible = pages.filter((p) => p.status === "visible");
  let items = visible.flatMap((p) => parsePage(p, cfg, source));
  // Same identity may appear in multiple pages. Keep differing dates for the
  // server to flag, but remove identical repeated records before transmission.
  const unique = new Map();
  for (const i of items) {
    const key = JSON.stringify([
      i.course,
      i.type,
      i.sourceId,
      observationKey(i),
      i.room,
      i.url,
    ]);
    const old = unique.get(key);
    unique.set(key, { ...old, ...i, ...observedMetadata(old, i) });
  }
  items = [...unique.values()];
  const outcome = visible.length
    ? "partial"
    : pages.some((p) => p.status === "sign_in")
      ? "sign_in"
      : pages.length
        ? "unavailable"
        : "open_required";
  const courses = [
    ...new Set(visible.flatMap((p) => discoverPage(p, cfg, source))),
  ];
  return { source, outcome, items, courses };
}
async function sync(manual) {
  if (running) return await get();
  running = true;
  activeManual = manual;
  const run = ++generation;
  const cancelled = () => generation !== run;
  let connection;
  try {
    await recoverTemporary();
    let saved = await get();
    if (!saved.handle || !saved.device) throw Error("Connect Lock In first.");
    if (!manual && !optedIn(saved)) return saved;
    const now = Date.now();
    await set({
      message: "Checking selected portal pages…",
    });
    connection = await siteTab("sync");
    const cfg = await checkedPairing(connection.tab, saved);
    if (cancelled()) return await get();
    if (!cfg.scanToken)
      throw Error(
        "Update Lock In Companion and website for scan authorization.",
      );
    await refreshTheme(connection.tab, saved).catch(() => {});
    // Validate before visiting a portal, not merely before submitting its report.
    let authorizationFailure;
    authorizeNavigation = async (scan) => {
      if (authorizationFailure) throw authorizationFailure;
      const live = await get();
      if (
        cancelled() ||
        live.handle !== saved.handle ||
        live.device !== saved.device ||
        (!manual && !optedIn(live))
      )
        throw Error("Sync cancelled");
      let checked;
      try {
        checked = await checkedPairing(connection.tab, saved, true, scan);
      } catch (e) {
        authorizationFailure = e;
        throw e;
      }
      if (cancelled()) throw Error("Sync cancelled");
      if (checked.semesterId !== cfg.semesterId) {
        authorizationFailure = Error("semester changed");
        throw authorizationFailure;
      }
      if (checked.syncConfigVersion !== cfg.syncConfigVersion) {
        authorizationFailure = Error("sync configuration changed");
        throw authorizationFailure;
      }
      cfg.scanToken = checked.scanToken;
      return checked;
    };
    if ((!cfg.courses?.length && !cfg.discover) || !cfg.start || !cfg.finish)
      throw Error("Configure your semester in Lock In.");
    if (cfg.protocol !== COMPANION_PROTOCOL || !cfg.semesterId)
      throw Error("Update Lock In to use Companion protocol 2.");
    const scope = saved.handle + ":" + saved.device + ":" + cfg.semesterId;
    if (saved.scope !== scope) {
      await set({
        scope,
        configVersion: cfg.syncConfigVersion,
        last: {},
        remembered: {},
        results: [],
        pendingBatches: {},
        rejectedScans: {},
        scanOffsets: {},
        nextRetry: {},
      });
      saved = await get();
    } else if (saved.configVersion !== cfg.syncConfigVersion) {
      await set({
        configVersion: cfg.syncConfigVersion,
        rejectedScans: {},
        last: {},
        remembered: {},
        scanOffsets: {},
        results: [],
      });
      saved = await get();
    }
    const due = ["Mosaic", "Avenue", "ChildsMath"].filter(
      (s) =>
        saved.enabledSources?.[s] !== false &&
        (manual || !saved.rejectedScans?.[s]) &&
        (saved.pendingBatches?.[s]?.length ||
          manual ||
          (now >= (saved.nextRetry?.[s] || 0) &&
            now - (saved.last?.[s] || 0) >= intervals[s] * 60000)),
    );
    if (!due.length) return saved;
    async function upload(source, batches) {
      let receipt;
      for (let i = 0; i < batches.length; i++) {
        await authorizeNavigation();
        const batch = batches[i];
        const current = await get();
        await set({
          pendingBatches: {
            ...current.pendingBatches,
            [source]: batches.slice(i),
          },
        });
        const res = await bridge(
          connection.tab,
          "sync",
          {
            device: saved.device,
            protocol: COMPANION_PROTOCOL,
            batch,
            scanToken: cfg.scanToken,
          },
          saved.handle,
        );
        if (revoked(res)) {
          await clearPairing(
            "Pairing revoked in Lock In. Connect again to resume.",
            saved,
            "revoked",
          );
          throw Error("Pairing revoked");
        }
        if (cancelled()) throw Error("Sync cancelled");
        if (!res.ok) {
          const message =
            res.payload?.message ||
            "Batch upload rejected (" + res.status + ")";
          const obsolete =
            res.status === 409 &&
            /semester changed|sync configuration changed|scan discarded|scan superseded/i.test(
              message,
            ) &&
            !/authorization expired/i.test(message);
          const permanent =
            [400, 413, 415, 422, 426].includes(res.status) ||
            (res.status === 409 && /unexpected batch sequence/i.test(message));
          if (obsolete || permanent) {
            const live = await get();
            await set({
              pendingBatches: { ...live.pendingBatches, [source]: [] },
              ...(permanent
                ? {
                    rejectedScans: { ...live.rejectedScans, [source]: message },
                  }
                : {}),
            });
          }
          throw Error(
            message +
              (permanent
                ? ". Automatic retry paused. If needed, discard the incomplete scan in Lock In, narrow the scan and use Sync now."
                : obsolete
                  ? ""
                  : "; will retry."),
          );
        }
        receipt = res.payload?.receipts?.find((r) => r.source === source);
        if (receipt)
          receipt = { ...receipt, ackVersion: res.payload.syncConfigVersion };
        if (
          !receipt ||
          receipt.scanId !== batch.scanId ||
          receipt.sequence !== batch.sequence ||
          receipt.final !== batch.final
        )
          throw Error("Batch acknowledgement missing; will retry.");
        if (receipt.ackVersion !== undefined)
          cfg.syncConfigVersion = receipt.ackVersion;
        const live = await get();
        await set({
          pendingBatches: {
            ...live.pendingBatches,
            [source]: batches.slice(i + 1),
          },
        });
      }
      const live = await get();
      const rejectedScans = { ...live.rejectedScans };
      delete rejectedScans[source];
      await set({ rejectedScans });
      return receipt;
    }
    async function refreshConfig(receipt) {
      const updated = { payload: await checkedPairing(connection.tab, saved) };
      if (cancelled()) throw Error("Sync cancelled");
      if (updated.payload.semesterId !== cfg.semesterId)
        throw Error("semester changed");
      if (
        receipt?.ackVersion !== undefined &&
        receipt.ackVersion !== updated.payload.syncConfigVersion
      )
        throw Error("sync configuration changed");
      Object.assign(cfg, updated.payload);
      await set({ configVersion: cfg.syncConfigVersion });
    }
    const tabs = await chrome.tabs.query({});
    const remembered = { ...saved.remembered };
    const errors = [];
    let total = 0;
    let awaitingReview = false;
    for (const source of due) {
      if (cancelled()) return await get();
      const deadline =
        Date.now() +
        (source === "Avenue" ? 70000 : source === "ChildsMath" ? 35000 : 20000);
      await set({
        message: "Checking " + source + "…",
        activeSource: source,
        lastAttempt: { ...(await get()).lastAttempt, [source]: now },
      });
      try {
        await authorizeNavigation();
        const pending = (await get()).pendingBatches?.[source];
        if (
          pending?.length &&
          !Number.isSafeInteger(pending[0].scanGeneration)
        ) {
          const current = await get();
          await set({
            pendingBatches: { ...current.pendingBatches, [source]: [] },
          });
          throw Error(
            "Obsolete saved scan discarded. Sync again; discard any incomplete legacy scan in Lock In.",
          );
        }
        if (pending?.length) {
          const receipt = await upload(source, pending);
          await refreshConfig(receipt);
          const current = await get();
          await set({
            results: [
              {
                ...receipt,
                incomplete: !receipt.coverage?.complete,
                detail: "Resumed saved scan.",
              },
              ...(current.results || []).filter((r) => r.source !== source),
            ],
            last: receipt.coverage?.complete
              ? { ...current.last, [source]: now }
              : current.last,
          });
          total += receipt.added + receipt.updated;
          awaitingReview ||= !!receipt.pending;
          continue;
        }
        const scanId = crypto.randomUUID();
        const authorization = await authorizeNavigation({ source, scanId });
        const scanGeneration = authorization.scanGeneration;
        if (!Number.isSafeInteger(scanGeneration) || scanGeneration <= 0)
          throw Error("Update Lock In to authorize source scans.");
        const matching = tabs
          .filter((t) => sourceFor(t.url) === source)
          .slice(0, 20);
        const openPages = await Promise.all(
          matching.map((t) => readTab(t, source)),
        );
        const pages = [];
        const following = saved.follow !== false;
        // Open pages provide safe navigation hints, not proof of freshness.
        // A fresh temporary roster/schedule is required even if one is open.
        if (following) {
          const opened = await openTemporary(entries[source]);
          try {
            const tab = await tabComplete(opened.id);
            let page = await readTab(
              tab,
              source,
              true,
              cfg.portalStart || cfg.start,
            );
            if (
              source === "Avenue" &&
              page.status === "visible" &&
              !navigationTargets(page, cfg, source).some((x) => x.courseHome)
            ) {
              await delay(800);
              page = await readTab(
                await tabComplete(opened.id, 2500),
                source,
                true,
                cfg.portalStart || cfg.start,
              );
            }
            if (sourceFor(tab?.url) !== source)
              page = {
                status: /login|signin|auth|microsoftonline/i.test(
                  tab?.url || "",
                )
                  ? "sign_in"
                  : "unavailable",
              };
            pages.push(page);
          } finally {
            await closeTemporary(opened.id);
          }
        } else {
          pages.push(
            ...openPages.map((p) => ({
              ...p,
              coverageReasons: [
                ...(p.coverageReasons || []),
                "navigation disabled; open page not freshness verified",
              ],
            })),
          );
        }
        const seen = new Set(
          pages
            .filter((p) => p.status === "visible")
            .map((p) => p.revisit)
            .filter(Boolean),
        );
        cfg.scanOffset = (await get()).scanOffsets?.[source] || 0;
        cfg.scanProgress = undefined;
        if (following && source !== "Mosaic" && !cancelled())
          await followPortal(pages, cfg, source, seen, deadline, cancelled);
        const freshRoster =
          following &&
          pages.some((p) => p.status === "visible" && p.pageKind === "roster");
        if (
          following &&
          !cancelled() &&
          (source === "Mosaic" || (source === "Avenue" && !freshRoster))
        ) {
          const hints = [
            ...new Set([
              ...openPages.map((p) => p.revisit).filter(Boolean),
              ...(remembered[source] || []),
            ]),
          ];
          pages.push(
            ...(await revisit(hints, source, seen, deadline, cancelled)),
          );
        }
        // If a fresh check failed, don't overwrite a usable previous snapshot
        // with stale data from a student tab.
        if (cancelled()) return await get();
        remembered[source] = [
          ...new Set([
            ...pages.map((p) => p.revisit).filter(Boolean),
            ...(remembered[source] || []),
          ]),
        ].slice(0, 16);
        const report = combine(pages, cfg, source);
        const counts = (kind) =>
          pages.filter((p) => p.status === "visible" && p.pageKind === kind)
            .length;
        const dated = pages.reduce(
          (sum, p) =>
            sum + (p.datedLines?.length || 0) + (p.cards?.length || 0),
          0,
        );
        const candidates = pages.reduce(
          (sum, p) =>
            sum +
            navigationTargets(p, cfg, source).filter((x) => !x.courseHome)
              .length,
          0,
        );
        const dateLinks = new Set(
          pages.flatMap((p) =>
            navigationTargets(p, cfg, source)
              .filter(
                (x) => x.dateList || /\/lms\/|announce\.php/i.test(x.href),
              )
              .map((x) => x.href),
          ),
        ).size;
        const rosterDates =
          source === "Avenue" ? avenueDateTargets(pages, cfg).length : 0;
        const attempts = pages.filter((p) => p.attemptedDateList).length;
        const failed = pages.filter(
          (p) => p.attemptedDateList && p.status !== "visible",
        ).length;
        // Local counts only: do not upload page content for diagnostics.
        const byCourse = new Map();
        if (source === "Avenue") {
          for (const p of pages) {
            if (p.status !== "visible" || p.pageKind !== "dates") continue;
            const code = p.verifiedCourse || course(p.title, cfg);
            if (!code) continue;
            const count = byCourse.get(code) || { seen: 0, matched: 0 };
            count.seen += (p.datedLines?.length || 0) + (p.cards?.length || 0);
            byCourse.set(code, count);
          }
          for (const item of report.items) {
            if (!byCourse.has(item.course)) continue;
            const count = byCourse.get(item.course);
            count.matched++;
          }
        }
        const breakdown = [...byCourse]
          .filter(([, v]) => v.seen || v.matched)
          .map(([c, v]) => c + ": " + v.matched + "/" + v.seen)
          .join("; ");
        const rawRoster = pages.filter(
          (p) => p.status === "visible" && p.pageKind === "roster",
        );
        const rosterCards = rawRoster.flatMap((p) =>
          (p.navigation || []).filter((x) => x.courseHome),
        );
        const eligibleCards = rawRoster.flatMap((p) =>
          navigationTargets(p, cfg, source).filter((x) => x.courseHome),
        );
        const observedTerms = [
          ...new Set(
            (source === "Mosaic" ? pages : rawRoster)
              .map((p) => p.selectedTerm)
              .filter(Boolean),
          ),
        ];
        const availableTerms = [
          ...new Set(rawRoster.flatMap((p) => p.availableTerms || [])),
        ];
        const scope = ` Planner: ${cfg.start} to ${cfg.finish}; automatic discovery ${cfg.discover ? "on" : "off"}; ${cfg.courses.length} configured, ${cfg.excludedCourses?.length || 0} excluded.`;
        const rosterTrace =
          source === "Mosaic"
            ? ""
            : ` Roster cards: ${rosterCards.length} visible, ${eligibleCards.length} eligible.${source === "Avenue" ? " Selected: " + (observedTerms.join(", ") || "not detected") + ". Available: " + (availableTerms.join(", ") || "not detected") + "." : ""}`;
        const trace =
          source === "Mosaic"
            ? scope +
              " Displayed term: " +
              (observedTerms.join(", ") || "not detected") +
              "."
            : ` Scanned ${counts("roster")} roster, ${counts("course")} course, ${counts("dates")} date lists, ${counts("content")} content lists; ${candidates} matching list links (${dateLinks} date links; ${rosterDates} roster-derived list targets), ${attempts} date visits, ${failed} unavailable, ${dated} dated rows/cards, ${pages.reduce((n, p) => n + (p.materials?.length || 0), 0)} material links. ${pages.filter((p) => p.attemptedCourse && p.status !== "visible").length} course navigation failures.${breakdown ? " By course (matched/dated): " + breakdown + "." : ""}`;
        const incomplete = pages.some(
          (p) =>
            p.status !== "visible" &&
            (p.failure === "scan_limit" ||
              p.attemptedDateList ||
              p.attemptedMaterialList ||
              p.attemptedCourse),
        );
        const wrongTerm =
          source === "Mosaic" &&
          observedTerms.length > 0 &&
          observedTerms.every((term) => termConfirmed(term, cfg) === false);
        if (cancelled()) return await get();
        const reasons = [
          ...new Set([
            ...pages.flatMap((p) => p.coverageReasons || []),
            ...(incomplete ? ["navigation incomplete"] : []),
            ...(wrongTerm ? ["wrong term"] : []),
            ...(Date.now() >= deadline ? ["scan time limit"] : []),
            ...(tabs.filter((t) => sourceFor(t.url) === source).length > 20
              ? ["open tab cap"]
              : []),
            ...(!following ? ["course navigation disabled"] : []),
            ...(source !== "Mosaic" && !freshRoster
              ? ["roster not verified"]
              : []),
            ...(pages.some((p) => p.status !== "visible")
              ? ["unavailable page"]
              : []),
            ...(report.outcome !== "partial" ? ["no usable page"] : []),
          ]),
        ];
        const coverage = {
          complete: reasons.length === 0,
          reasons:
            reasons.length > 32
              ? [...reasons.slice(0, 31), "additional coverage warnings"]
              : reasons,
          rows: report.items.length,
          courses: report.courses.length,
          eligiblePages: cfg.scanProgress?.eligible ?? pages.length,
          attemptedPages: cfg.scanProgress?.attempted ?? pages.length,
          remainingPages: cfg.scanProgress?.remaining ?? 0,
          readablePages: pages.filter((p) => p.status === "visible").length,
        };
        // Wrong-term pages do not become an authorization snapshot.
        if (wrongTerm || !following) {
          report.outcome = "unavailable";
          report.items = [];
          report.courses = [];
          coverage.rows = 0;
          coverage.courses = 0;
        }
        const batches = makeBatches(
          report,
          cfg,
          coverage,
          scanId,
          scanGeneration,
        );
        const checkpoint = await get();
        await set({
          scanOffsets: {
            ...checkpoint.scanOffsets,
            [source]: coverage.complete ? 0 : cfg.scanProgress?.nextOffset || 0,
          },
          pendingBatches: { ...checkpoint.pendingBatches, [source]: batches },
        });
        const receipt = await upload(source, batches);
        await refreshConfig(receipt);
        if (
          receipt.pending !== undefined &&
          (receipt.pending > 0 || report.courses.length > 0)
        )
          awaitingReview = true;
        const current = await get();
        const detail =
          pages.some(
            (p) =>
              p.status === "visible" &&
              /fall|winter|summer|spring/i.test(
                [p.title, ...(p.headings || [])].join(" "),
              ),
          ) &&
          !report.items.length &&
          !report.courses.length
            ? "No matching semester records; check the selected term."
            : !report.items.length && report.courses.length
              ? "Courses detected; no matching dated work or materials yet."
              : !report.items.length && report.outcome === "partial"
                ? "No matching records across " +
                  pages.length +
                  " checked page(s). Open the course assignment or Important Dates list and retry."
                : "";
        await set({
          results: [
            {
              ...receipt,
              detectedCourses: report.courses.length,
              incomplete: !coverage.complete,
              detail:
                detail +
                (coverage.complete
                  ? ""
                  : " Incomplete coverage: " +
                    coverage.reasons.join(", ") +
                    ".") +
                trace +
                (source === "Mosaic" ? "" : scope + rosterTrace),
              pages: pages.length,
            },
            ...(current.results || []).filter((r) => r.source !== source),
          ],
          // Failed authentication or wrong semester retries at the next alarm.
          last:
            report.outcome === "partial" && coverage.complete
              ? { ...current.last, [source]: now }
              : current.last,
          nextRetry: {
            ...current.nextRetry,
            [source]: coverage.complete ? 0 : now + 30 * 60000,
          },
          remembered,
        });
        total += receipt.added + receipt.updated;
      } catch (e) {
        if (cancelled()) return await get();
        const current = await get();
        // Authorization failure is not a portal failure; do not visit the next source.
        if (
          e instanceof Error &&
          /Lock In unavailable|paired Lock In account|Pairing revoked|Update Lock In Companion|Pairing changed/.test(
            e.message,
          )
        ) {
          await set({ message: e.message });
          return await get();
        }
        errors.push(source);
        if (
          e instanceof Error &&
          /semester changed|sync configuration changed/i.test(e.message)
        ) {
          await set({
            message: e.message + ". Sync again for the current semester.",
          });
          return await get();
        }
        await set({
          nextRetry: { ...current.nextRetry, [source]: now + 30 * 60000 },
          results: [
            {
              source,
              outcome: "unavailable",
              added: 0,
              updated: 0,
              held: 0,
              skipped: 0,
              at: new Date().toISOString(),
              incomplete: true,
              coverage: {
                complete: false,
                reasons: [
                  current.rejectedScans?.[source]
                    ? "upload permanently rejected"
                    : "upload or navigation interrupted",
                ],
                rows: 0,
                courses: 0,
              },
              detail:
                e instanceof Error ? e.message : "Could not check this source.",
            },
            ...(current.results || []).filter((r) => r.source !== source),
          ],
        });
      }
    }
    if (cancelled()) return await get();
    await set({
      message: awaitingReview
        ? "Scan complete. Open Lock In to review and confirm your first import."
        : (total
            ? total + " new or updated records saved."
            : "Check complete. See each portal's status below.") +
          (errors.length ? " Review: " + errors.join(", ") + "." : ""),
      activeSource: "",
    });
    return await get();
  } finally {
    authorizeNavigation = undefined;
    if (connection?.temporary && connection.id)
      await closeTemporary(connection.id);
    running = false;
    activeManual = false;
    if (!cancelled()) await set({ activeSource: "" });
  }
}
async function disconnect() {
  generation++;
  const saved = await get();
  const tabs = await chrome.tabs.query({ url: SITE + "/*" });
  const tab = tabs.find((t) => origin(t.url) === SITE);
  if (tab && saved.device && saved.handle)
    await bridge(
      tab,
      "disconnect",
      { device: saved.device },
      saved.handle,
    ).catch(() => {});
  await clearPairing(
    "Disconnected locally. You can revoke any remaining pairing under Import & sync in Lock In.",
    saved,
  );
  return await get();
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return false;
  (async () => {
    switch (msg.type) {
      case "state": {
        if (msg.verify) await verifyPopup(msg.verify === "force");
        const state = await get();
        if (
          !running &&
          (state.activeSource ||
            /^(Checking selected portal pages|Checking .*…|Testing .*…)/.test(
              state.message || "",
            ))
        ) {
          await set({
            message: "Previous scan interrupted. Click Sync now to retry.",
            activeSource: "",
          });
          return { ...(await get()), running };
        }
        return { ...state, automatic: optedIn(state), running };
      }
      case "theme":
        await refreshTheme().catch(() => {});
        return { ...(await get()), running };
      case "pair":
        return pair();
      case "sync":
        if (!running)
          void sync(true).catch((e) =>
            set({
              message: e instanceof Error ? e.message : "Sync failed.",
              activeSource: "",
            }),
          );
        return { ...(await get()), running };
      case "disconnect":
        return disconnect();
      case "open":
        if (entries[msg.source])
          await chrome.tabs.create({ url: entries[msg.source] });
        return get();
      case "settings": {
        const automatic = msg.automatic === true,
          follow = msg.follow === true;
        const before = await get();
        const changedScope =
          (msg.enabledSources &&
            sources.some(
              (s) =>
                (msg.enabledSources[s] !== false) !==
                (before.enabledSources?.[s] !== false),
            )) ||
          follow !== (before.follow !== false);
        if (running && (changedScope || (!automatic && !activeManual))) {
          generation++;
          await set({
            message: "Sync settings changed. Start a new check to continue.",
            activeSource: "",
          });
        }
        await set({
          automatic,
          automaticConsent: automatic,
          follow,
          ...(msg.enabledSources
            ? {
                enabledSources: Object.fromEntries(
                  sources.map((s) => [s, msg.enabledSources[s] !== false]),
                ),
              }
            : {}),
        });
        await ensureAlarm(automatic && !!before.device && !!before.handle);
        return get();
      }
      default:
        throw Error("Unknown action");
    }
  })()
    .then(async () => reply({ ok: true, ...(await popupState()) }))
    .catch(async (e) => {
      const message = e instanceof Error ? e.message : "Sync failed.";
      await set({ message });
      reply({ ok: false, ...(await popupState()) });
    });
  return true;
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM)
    void sync(false).catch((e) =>
      set({
        message: e instanceof Error ? e.message : "Automatic sync failed.",
      }),
    );
});
function restoreAlarm() {
  void get()
    .then(async (s) => {
      await setToolbarTheme("Sakura");
      await recoverTemporary();
      // Recovery is an alarm, not authorization to visit portals.
      // Keep it even if startup is offline or the website session expired.
      await ensureAlarm(!!s.handle && !!s.device && optedIn(s));
      if (s.handle && s.device && optedIn(s)) {
        const connection = await siteTab("sync");
        try {
          await checkedPairing(connection.tab, s);
          const live = await get();
          await ensureAlarm(live.device === s.device && optedIn(live));
        } finally {
          if (connection.temporary && connection.id)
            await closeTemporary(connection.id);
        }
      } else if (s.automatic && !s.automaticConsent) {
        await set({
          automatic: false,
          message: "Choose Automatic sync to allow background portal visits.",
        });
      }
    })
    .catch((e) =>
      set({
        message:
          e instanceof Error
            ? e.message
            : "Could not restore automatic checks.",
      }),
    );
}
chrome.runtime.onStartup.addListener(restoreAlarm);
chrome.runtime.onInstalled?.addListener(restoreAlarm);

// A normal website navigation also refreshes the toolbar badge. No new tabs.
chrome.tabs.onUpdated?.addListener((_id, change, tab) => {
  if (change.status === "complete" && origin(tab.url) === SITE)
    void refreshTheme(tab).catch(() => {});
});
