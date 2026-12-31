import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { empty, type Data, type Item } from "@/app/model";
import { ingestCompanion } from "@/app/sync/companion";
import {
  initializeContract,
  configSignature,
} from "@/app/sync/companion-contract";
import { acceptBatch, reserveScan } from "@/app/sync/companion-batches";
import { collectVisible } from "../extension/collector.js";

const A = "https://avenue.cllmcmaster.ca";
const C = "https://www.childsmath.ca/childsa/forms/";
const S = "https://lock-in.example.invalid";
const alarmName = "lock-in-companion";
const minute = 60_000;

function element(innerText: string, href = "") {
  return {
    innerText,
    textContent: innerText,
    href,
    getAttribute: (key: string) => (key === "href" ? href : null),
    getClientRects: () => [1],
    querySelectorAll: () => [],
    querySelector: () => null,
  };
}

// The fixtures represent rendered student-facing rows, not pre-parsed records.
function table(lines: string[]) {
  return {
    ...element(""),
    rows: lines.map((line) => ({ cells: [element(line)] })),
  };
}
function fixture(
  url: string,
  title: string,
  headings: string[],
  links: ReturnType<typeof element>[],
  lines: string[],
  panelText = "",
) {
  const selectors: Record<string, unknown[]> = {
    "a[href]": links,
    "h1,h2,h3,[role=heading],d2l-navigation-course-selector": headings.map(
      (x) => element(x),
    ),
    table: lines.length ? [table(lines)] : [],
  };
  const panel = panelText ? element(panelText) : null;
  for (const [name, value] of Object.entries({
    document: {
      title,
      querySelectorAll: (s: string) => selectors[s] || [],
      querySelector: (s: string) => (s === "#column2" ? panel : null),
    },
    location: new URL(url),
    getComputedStyle: () => ({ visibility: "visible" }),
  }))
    Object.defineProperty(globalThis, name, { configurable: true, value });
}

function legacyItem(item: Item) {
  const copy = { ...item };
  delete copy.providerRecordId;
  delete copy.providerAliases;
  delete copy.providerConfidence;
  return copy;
}
function snapshot(): Data {
  const path = process.env.LOCK_IN_PLAYGROUND_SNAPSHOT;
  if (path)
    return {
      ...structuredClone(empty),
      ...JSON.parse(readFileSync(path, "utf8")).data,
    };
  const data = {
    ...structuredClone(empty),
    courses: ["COMPSCI 1MD3", "MATH 1ZA3"],
    names: ["", ""],
    times: ["09:00", "10:00"],
    start: "2026-09-01",
    finish: "2026-12-31",
    zone: "America/Toronto",
    autoCourses: true,
  };
  return ingestCompanion(data, [
    {
      source: "Avenue",
      outcome: "partial",
      items: [
        {
          course: "COMPSCI 1MD3",
          type: "Assignment",
          title: "Assignment 0",
          sourceId: "fixture-a",
          date: "2026-09-23",
          time: "23:59",
        },
      ],
    },
    {
      source: "ChildsMath",
      outcome: "partial",
      items: [
        {
          course: "MATH 1ZA3",
          type: "Assignment",
          title: "Assignment #0",
          sourceId: "fixture-c",
          date: "2026-09-18",
          time: "23:59",
        },
      ],
    },
  ]).data;
}

test("paired browser automatically checks new portal work with all tabs closed", async () => {
  const legacy = snapshot();
  // Model data persisted before protocol 2; those rows had only external IDs.
  legacy.items = legacy.items.map((item) => legacyItem(item));
  const initial = initializeContract(legacy);
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE planner (data TEXT NOT NULL)");
  db.prepare("INSERT INTO planner VALUES (?)").run(JSON.stringify(initial));
  const read = (): Data =>
    JSON.parse(String(db.prepare("SELECT data FROM planner").get()?.data));
  const receipts: {
    source: string;
    added: number;
    updated: number;
    held: number;
    skipped: number;
    received: number;
  }[] = [];
  type Batch = Parameters<typeof acceptBatch>[2];
  type Storage = {
    theme?: string;
    device?: string;
    scope?: string;
    configVersion?: number;
    last: Record<string, number>;
    pendingBatches: Record<string, Batch[]>;
  } & Record<string, unknown>;
  const storage: Storage = { last: {}, pendingBatches: {} };
  const tabs = new Map<number, string>();
  const staleTabs = new Set<number>();
  const portals = new Map<string, Item[]>();
  for (const item of initial.items) {
    if (item.source !== "Avenue" && item.source !== "ChildsMath") continue;
    const key = item.source + "|" + initial.courses[item.c];
    portals.set(key, [...(portals.get(key) || []), item]);
  }
  const originalNow = Date.now;
  const clockStart = Date.parse("2026-12-30T15:00:00Z");
  let now = clockStart;
  Date.now = () => now;
  let nextTab = 0;
  let scheduled = false;
  let alarmPeriod = 0;
  let selected = "";
  let profileTheme = "Ocean";
  let themeAuthorized = true;
  let toolbarIcon = "";
  type Reply = { running?: boolean; ok?: boolean; theme?: string };
  type Events = {
    message: (
      value: { type: string } & Record<string, unknown>,
      sender: { id: string },
      resolve: (reply: Reply) => void,
    ) => void;
    alarm: (value: { name: string }) => void;
    startup: () => void;
    installed: () => void;
    updated: (...args: unknown[]) => void;
    removed: (...args: unknown[]) => void;
  };
  const events = {} as Events;
  const event = <K extends keyof Events>(name: K) => ({
    addListener: (fn: Events[K]) => (events[name] = fn),
  });
  const courseIds = new Map(
    initial.courses.map((code, i) => [String(100 + i), code]),
  );
  const childCourses = initial.courses.filter((c) =>
    ["MATH 1ZA3", "MATH 1B03"].includes(c),
  );
  const childPath = (code: string) =>
    C + (code === "MATH 1ZA3" ? "1zStuff/" : "1bStuff/");
  const due = (i: Item) => i.date + (i.time ? " " + i.time : "");
  let childHasImportantDates = true;
  let mosaicSignedIn = false;
  let loseMiddleAck = false;
  let rejectStorage = false;
  let rejectedUploads = 0;
  async function collect(url: string, source: string, expand: boolean) {
    const u = new URL(url);
    const path = u.pathname;
    if (source === "Avenue") {
      if (path === "/d2l/home")
        fixture(
          url,
          "McMaster University",
          [],
          [...courseIds].map(([id, c]) =>
            element(c + " Fall 2026", A + "/d2l/home/" + id),
          ),
          [],
        );
      else {
        const id = u.searchParams.get("ou") || path.split("/").at(-1);
        const c = courseIds.get(id || "")!;
        const isDates = path.includes("/lms/");
        const quizzes = path.includes("/quizzing/");
        const rows = (portals.get("Avenue|" + c) || []).filter((i) =>
          quizzes ? i.type !== "Assignment" : i.type === "Assignment",
        );
        fixture(
          url,
          (isDates ? "Assignments - " : "Homepage - ") + c + " Fall 2026",
          [],
          isDates
            ? []
            : [
                element(
                  "Assignments",
                  A + "/d2l/lms/dropbox/dropbox.d2l?ou=" + id,
                ),
                element(
                  "Quizzes",
                  A + "/d2l/lms/quizzing/quizzing.d2l?ou=" + id,
                ),
              ],
          isDates ? rows.map((i) => i.title + "\nDue on " + due(i)) : [],
        );
      }
    } else if (source === "ChildsMath") {
      if (path.endsWith("main_intro.php"))
        fixture(
          url,
          "childsmath Intro Page",
          [],
          childCourses.map((c) =>
            element(c + " F26", childPath(c) + "student_admin.php"),
          ),
          [],
        );
      else if (path.endsWith("student_admin.php")) {
        selected = path.includes("1zStuff") ? "MATH 1ZA3" : "MATH 1B03";
        fixture(
          url,
          "Student Admin Page",
          [selected + " F26"],
          [
            ...(childHasImportantDates
              ? [
                  element(
                    "Course Information",
                    childPath(selected) + "announce.php",
                  ),
                ]
              : []),
            ...(portals.get("ChildsMath|" + selected) || [])
              .filter((i) => /^Assignment\s*#?\s*\d+$/i.test(i.title))
              .map((i) => ({
                ...element(i.title, childPath(selected) + "assignment.php"),
                parentElement: element(i.title + " (Due date: " + due(i) + ")"),
              })),
          ],
          [],
        );
      } else {
        const info = childPath(selected) + "announce.php";
        assert.ok(url === info || url === info + "?comp=dates");
        if (url === info)
          fixture(
            url,
            "Course Information",
            [selected + " F26"],
            [element("Important Dates", info + "?comp=dates")],
            [],
          );
        else
          fixture(
            url,
            "Course Information",
            [],
            [],
            [],
            selected +
              " F26\nImportant Dates\n" +
              (portals.get("ChildsMath|" + selected) || [])
                .map((i) => i.title + ": " + due(i))
                .join("\n"),
          );
      }
    } else {
      // Signed-out export displays instructions instead of a timetable.
      return mosaicSignedIn
        ? {
            status: "visible",
            pageKind: "schedule",
            title: "Your Timetable - 2026 Fall Term",
            headings: [],
            selectedTerm: "2026 Fall Term",
            tables: [],
            cards: [],
            grid: [],
            navigation: [],
          }
        : { status: "sign_in", selectedTerm: "2026 Fall Term" };
    }
    return await collectVisible(source, expand);
  }

  const chromeMock = {
    action: {
      setIcon: async ({ path }: { path: Record<string, string> }) => {
        toolbarIcon = path["32"];
      },
    },
    runtime: {
      id: "synthetic",
      onMessage: event("message"),
      onStartup: event("startup"),
      onInstalled: event("installed"),
    },
    storage: {
      local: {
        get: async () => structuredClone(storage),
        set: async (v: Record<string, unknown>) =>
          Object.assign(storage, structuredClone(v)),
        remove: async (keys: string[]) =>
          keys.forEach((k) => delete storage[k]),
      },
    },
    alarms: {
      onAlarm: event("alarm"),
      get: async () =>
        scheduled
          ? { name: alarmName, periodInMinutes: alarmPeriod }
          : undefined,
      create: async (_: string, v: { periodInMinutes: number }) => {
        scheduled = true;
        alarmPeriod = v.periodInMinutes;
      },
      clear: async () => {
        scheduled = false;
      },
    },
    tabs: {
      query: async () =>
        [...tabs].map(([id, url]) => ({
          id,
          url,
          status: "complete",
          active: false,
        })),
      create: async ({ url }: { url: string }) => {
        tabs.set(++nextTab, url);
        return { id: nextTab };
      },
      get: async (id: number) => ({
        id,
        url: tabs.get(id),
        status: "complete",
        active: false,
      }),
      update: async (id: number, { url }: { url: string }) => {
        tabs.set(id, url);
        return { id };
      },
      remove: async (id: number) => {
        tabs.delete(id);
      },
    },
    scripting: {
      executeScript: async ({
        target,
        args,
      }: {
        target: { tabId: number };
        args: unknown[];
      }) => {
        const url = tabs.get(target.tabId)!;
        if (url.startsWith(S)) {
          const [action, raw, handle] = args;
          const payload = raw as {
            device: string;
            batch: Batch;
            source?: Batch["source"];
            scanId?: string;
          };
          if (action === "appearance") {
            assert.equal(handle, "synthetic");
            return [
              {
                result: themeAuthorized
                  ? { ok: true, payload: { theme: profileTheme } }
                  : { ok: false, status: 401 },
              },
            ];
          }
          if (action === "disconnect") return [{ result: { ok: true } }];
          if (action === "get") {
            let scanGeneration: number | undefined;
            if (payload?.source && payload.scanId) {
              const reservation = reserveScan(
                read(),
                payload.device,
                payload.source,
                payload.scanId,
              );
              scanGeneration = reservation.scanGeneration;
              db.prepare("UPDATE planner SET data = ?").run(
                JSON.stringify(reservation.data),
              );
            }
            return [
              {
                result: {
                  ok: true,
                  payload: {
                    handle: "synthetic",
                    protocol: 2,
                    contract: "2.1",
                    origin: S,
                    scanToken: "fixture-token",
                    scanGeneration,
                    semesterId: read().semesterId,
                    syncConfigVersion: read().syncConfigVersion,
                    courses: read().courses,
                    start: initial.start,
                    finish: initial.finish,
                    zone: initial.zone,
                    discover: initial.autoCourses,
                  },
                },
              },
            ];
          }
          if (action === "pair")
            return [
              {
                result: {
                  ok: true,
                  payload: { protocol: 2, contract: "2.1", origin: S },
                },
              },
            ];
          assert.equal(action, "sync");
          if (
            rejectStorage &&
            payload.batch.source === "Avenue" &&
            payload.batch.sequence === 1
          ) {
            rejectedUploads++;
            return [
              {
                result: {
                  ok: false,
                  status: 413,
                  payload: { message: "Scan storage limit reached" },
                },
              },
            ];
          }
          const previous = read();
          const accepted = acceptBatch(previous, payload.device, payload.batch);
          const result = { ...accepted, receipts: [accepted.receipt] };
          if (configSignature(previous) !== configSignature(result.data))
            result.data.syncConfigVersion =
              (previous.syncConfigVersion || 1) + 1;
          db.prepare("UPDATE planner SET data = ?").run(
            JSON.stringify(result.data),
          );
          receipts.push(...result.receipts);
          if (
            loseMiddleAck &&
            payload.batch.source === "Avenue" &&
            payload.batch.sequence === 1
          ) {
            loseMiddleAck = false;
            return [{ result: { ok: false, status: 0, payload: null } }];
          }
          return [
            { result: { ok: true, payload: { receipts: result.receipts } } },
          ];
        }
        // DOM globals only exist in this isolated test; the collector reads them synchronously.
        if (staleTabs.has(target.tabId)) {
          return [
            {
              result: {
                status: "visible",
                pageKind: url.includes("/lms/") ? "dates" : "roster",
                title: "COMPSCI 1MD3 Fall 2026",
                selectedTerm: "2026 Fall",
                revisit: url,
                navigation: [
                  {
                    title: "COMPSCI 1MD3 Fall 2026",
                    href: A + "/d2l/home/100",
                    courseHome: true,
                  },
                ],
                datedLines: [],
              },
            },
          ];
        }
        return [
          { result: await collect(url, String(args[0]), Boolean(args[1])) },
        ];
      },
    },
  };
  Object.defineProperty(globalThis, "chrome", {
    configurable: true,
    value: chromeMock,
  });
  const message = (type: string, extra = {}) =>
    new Promise<Reply>((resolve) =>
      events.message({ type, ...extra }, { id: "synthetic" }, resolve),
    );
  async function tick(minutes: number) {
    now = clockStart + minutes * minute;
    const count = receipts.length;
    assert.ok(scheduled, "a real alarm must be registered before it can fire");
    events.alarm({ name: alarmName });
    for (let i = 0; i < 2000; i++) {
      await new Promise((r) => setTimeout(r, 10));
      if (!(await message("state")).running) return receipts.slice(count);
    }
    throw Error("Alarm did not finish");
  }
  try {
    await import("../extension/worker.js");
    assert.equal((await message("pair")).ok, true);
    assert.equal(
      scheduled,
      false,
      "Pairing does not consent to background visits",
    );
    await message("settings", { automatic: true, follow: true });
    assert.equal(scheduled, true);
    assert.equal(alarmPeriod, 30);
    assert.equal(storage.theme, "Ocean");
    assert.match(toolbarIcon, /Ocean\/icon-32.png$/);
    profileTheme = "Violet";
    assert.equal((await message("theme")).theme, "Violet");
    assert.match(toolbarIcon, /Violet\/icon-32.png$/);
    themeAuthorized = false;
    profileTheme = "Honey";
    assert.equal((await message("theme")).theme, undefined);
    themeAuthorized = true;
    tabs.clear(); // user closes planner and all portal tabs, leaving Chrome running
    assert.equal((await message("theme")).theme, undefined);
    assert.equal(tabs.size, 0);
    storage.scope = "synthetic:" + storage.device + ":" + initial.semesterId;
    storage.configVersion = initial.syncConfigVersion;
    storage.last = {
      Avenue: clockStart,
      ChildsMath: clockStart,
      Mosaic: clockStart,
    };
    const add = (source: string, code: string, title: string) => {
      const key = source + "|" + code;
      portals.set(key, [
        ...(portals.get(key) || []),
        {
          title,
          date: "2026-12-31",
          time: "23:59",
          type: "Assignment",
        } as Item,
      ]);
    };
    add("Avenue", "COMPSCI 1MD3", "Synthetic background assignment");
    add("ChildsMath", "MATH 1ZA3", "Assignment #987");
    const first = await tick(30);
    assert.deepEqual(
      first.map((r) => [r.source, r.added, r.skipped]),
      [["Avenue", 1, 0]],
    );
    assert.equal(read().items.length, initial.items.length + 1);
    assert.equal(storage.theme, "Honey");
    assert.match(toolbarIcon, /Honey\/icon-32.png$/);
    const second = await tick(60);
    assert.deepEqual(
      second.map((r) => [r.source, r.added, r.skipped]),
      [
        ["Avenue", 0, 0],
        ["ChildsMath", 1, 0],
      ],
    );
    assert.equal(read().items.length, initial.items.length + 2);
    const third = await tick(120);
    assert.ok(
      third.every(
        (r) =>
          r.added === 0 && r.updated === 0 && r.held === 0 && r.skipped === 0,
      ),
    );
    assert.equal(read().items.length, initial.items.length + 2);
    const preserved = read().items.filter((i) =>
      initial.items.some((o) => o.id === i.id),
    );
    // Released ChildsMath headers now carry an actual availability observation
    // through the wire. Previously this field was stripped from every batch.
    for (const item of preserved) {
      const original = initial.items.find((i) => i.id === item.id)!;
      if (
        item.source === "ChildsMath" &&
        /^Assignment\s*#?\s*\d+$/i.test(item.title)
      )
        assert.ok(item.availableSince);
      assert.deepEqual(
        legacyItem({ ...item, availableSince: original.availableSince }),
        { ...original, availableSince: original.availableSince },
      );
    }
    assert.equal(tabs.size, 0);
    console.log(
      "PLAYGROUND",
      JSON.stringify({
        baseline: initial.items.length,
        final: read().items.length,
        first,
        second,
        repeat: third,
        tabs: tabs.size,
      }),
    );
    // A course can have no Important Dates page; a newly released header
    // still gets imported by the hourly sync using the same stable identity.
    childHasImportantDates = false;
    add("ChildsMath", "MATH 1ZA3", "Assignment #988");
    const fallback = await tick(180);
    assert.deepEqual(
      fallback.map((r) => [r.source, r.added, r.skipped]),
      [
        ["Avenue", 0, 0],
        ["ChildsMath", 1, 0],
      ],
    );
    assert.equal(read().items.length, initial.items.length + 3);
    assert.equal(
      read().items.filter((i) => i.title === "Assignment #988").length,
      1,
    );
    assert.equal(tabs.size, 0);
    // Change a previously synced deadline: it is held for review, not silently replaced.
    const key = "Avenue|COMPSCI 1MD3";
    const rows = portals.get(key)!;
    const changedRow = rows.find(
      (i) => i.title === "Synthetic background assignment",
    )!;
    changedRow.date = "2026-12-30";
    const changed = await tick(210);
    assert.equal(changed.find((r) => r.source === "Avenue")?.held, 1);
    assert.equal(
      read().items.find((i) => i.title === changedRow.title)?.date,
      "2026-12-31",
    );
    // When daily Mosaic becomes due, a sign-in failure does not defer retries for a day.
    storage.last.Mosaic = clockStart - 1440 * minute;
    const failedLogin = await tick(240);
    assert.equal(failedLogin.find((r) => r.source === "Mosaic")?.added, 0);
    assert.equal(storage.last.Mosaic, clockStart - 1440 * minute);
    mosaicSignedIn = true;
    const recovered = await tick(270);
    assert.ok(recovered.some((r) => r.source === "Mosaic"));
    assert.equal(storage.last.Mosaic, clockStart + 270 * minute);
    assert.equal(tabs.size, 0);
    const beforeBatch = read().items.length;
    for (let i = 0; i < 801; i++)
      add("Avenue", "COMPSCI 1MD3", "Batch assignment " + i);
    loseMiddleAck = true;
    await tick(300);
    assert.equal(read().items.length, beforeBatch);
    assert.equal(storage.pendingBatches.Avenue[0].sequence, 1);
    const scanId = storage.pendingBatches.Avenue[0].scanId;
    const scanGeneration = storage.pendingBatches.Avenue[0].scanGeneration;
    assert.ok(scanGeneration && scanGeneration > 0);
    assert.ok(
      storage.pendingBatches.Avenue.every(
        (b) => b.scanGeneration === scanGeneration,
      ),
    );
    await tick(330);
    assert.equal(storage.pendingBatches.Avenue.length, 0);
    assert.equal(read().items.length, beforeBatch + 801);
    assert.equal(read().companionSources?.Avenue?.scan?.id, scanId);
    assert.equal(
      read().companionSources?.Avenue?.scan?.generation,
      scanGeneration,
    );
    assert.equal(
      read().companionSources?.Avenue?.issuedGeneration,
      scanGeneration,
    );
    for (const url of [
      A + "/d2l/home",
      A + "/d2l/lms/dropbox/dropbox.d2l?ou=100",
    ]) {
      tabs.set(++nextTab, url);
      staleTabs.add(nextTab);
    }
    const studentTabs = [...tabs];
    add("Avenue", "COMPSCI 1MD3", "After stale open tabs");
    await tick(360);
    assert.ok(read().items.some((i) => i.title === "After stale open tabs"));
    assert.deepEqual([...tabs], studentTabs);
    const repeated = await tick(390);
    assert.equal(repeated.find((r) => r.source === "Avenue")?.added, 0);
    assert.deepEqual([...tabs], studentTabs);
    await message("settings", {
      automatic: true,
      follow: true,
      enabledSources: { Avenue: false, Mosaic: true, ChildsMath: true },
    });
    add("Avenue", "COMPSCI 1MD3", "Disabled source assignment");
    await tick(420);
    assert.ok(
      !read().items.some((i) => i.title === "Disabled source assignment"),
    );
    assert.deepEqual([...tabs], studentTabs);
    await message("settings", {
      automatic: true,
      follow: false,
      enabledSources: { Avenue: true, Mosaic: true, ChildsMath: true },
    });
    await tick(450);
    assert.ok(
      !read().items.some((i) => i.title === "Disabled source assignment"),
    );
    assert.deepEqual([...tabs], studentTabs);
    rejectStorage = true;
    await message("settings", { automatic: true, follow: true });
    await tick(480);
    assert.equal(rejectedUploads, 1);
    assert.equal(
      read().companionSources?.Avenue?.currentAttempt?.coverage?.complete,
      false,
    );
    assert.equal(
      storage.pendingBatches.Avenue.length,
      0,
      "permanent rejection removes the retry queue",
    );
    await tick(510);
    assert.equal(
      rejectedUploads,
      1,
      "automatic checks do not repeatedly submit a permanently rejected scan",
    );
    tabs.clear();
    staleTabs.clear();
    await message("settings", { automatic: false, follow: true });
    assert.equal(scheduled, false);
    // If a stale alarm event arrives after disabling, no request may occur.
    const before = receipts.length;
    events.alarm({ name: alarmName });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(receipts.length, before);
    await message("settings", { automatic: true, follow: true });
    scheduled = false;
    events.startup();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(scheduled, true);
    await message("disconnect");
    assert.equal(storage.theme, undefined);
    assert.match(toolbarIcon, /Sakura\/icon-32.png$/);
  } finally {
    Date.now = originalNow;
    db.close();
    for (const key of ["chrome", "document", "location", "getComputedStyle"])
      Reflect.deleteProperty(globalThis, key);
  }
});
