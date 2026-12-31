import assert from "node:assert/strict";
import test from "node:test";

test("ChildsMath visits information before selecting the next course", async () => {
  const callOrder: string[] = [];
  const base = "https://www.childsmath.ca/childsa/forms/";
  const calculus = base + "1zStuff/student_admin.php?Term=0";
  const linear = base + "1bStuff/student_admin.php";
  const info = base + "1zStuff/announce.php";
  const page = (
    title: string,
    headings: string[],
    pageKind: string,
    navigation: unknown[] = [],
    datedLines: string[] = [],
  ) => ({
    status: "visible",
    pageKind,
    title,
    headings,
    navigation,
    datedLines,
    tables: [],
    grid: [],
    cards: [],
    materials: [],
  });
  const roster = page("childsmath Intro Page", [], "roster", [
    { title: "Math 1A03/1ZA3 F26", href: calculus, courseHome: true },
    { title: "Math 1B03 F26", href: linear, courseHome: true },
  ]);
  let selected = "";
  const tabs = new Map<number, string>();
  let id = 0;
  const listener = { addListener() {} };
  // Mock only the Chrome navigation boundary; use the real worker and parser.
  Object.defineProperty(globalThis, "chrome", {
    configurable: true,
    value: {
      storage: { local: { get: async () => ({}), set: async () => {} } },
      runtime: { onMessage: listener, onStartup: listener },
      alarms: { onAlarm: listener },
      tabs: {
        async create({ url }: { url: string }) {
          tabs.set(++id, url);
          callOrder.push(url);
          if (url !== info) selected = url;
          return { id };
        },
        async update(id: number, { url }: { url: string }) {
          assert.ok(tabs.has(id));
          tabs.set(id, url);
          callOrder.push(url);
          return { id };
        },
        async get(id: number) {
          return { id, status: "complete", url: tabs.get(id), active: false };
        },
        async remove(id: number) {
          tabs.delete(id);
        },
      },
      scripting: {
        async executeScript({ target }: { target: { tabId: number } }) {
          const url = tabs.get(target.tabId);
          const result =
            url === calculus
              ? page("Student Admin Page", [], "course", [
                  {
                    title: "Course Information",
                    href: info,
                    courseHome: false,
                  },
                ])
              : url === info && selected === calculus
                ? page(
                    "Course Information",
                    ["Math 1A03/1ZA3 F26"],
                    "dates",
                    [],
                    ["Assignment #1: 11:59pm on Friday September 25th, 2026"],
                  )
                : page("Student Admin Page", ["Math 1B03 F26"], "course");
          return [{ result }];
        },
      },
    },
  });
  try {
    const { followPortal } = await import("../extension/worker.js");
    const { parsePage } = await import("../extension/parser.js");
    const cfg = {
      courses: ["MATH 1ZA3", "MATH 1B03"],
      start: "2026-09-01",
      finish: "2026-12-31",
      discover: true,
    };
    const pages = [roster];
    await followPortal(pages, cfg, "ChildsMath", new Set(), Date.now() + 10000);
    assert.deepEqual(callOrder, [calculus, info, linear]);
    assert.equal(
      pages.flatMap((p) => parsePage(p, cfg, "ChildsMath")).length,
      1,
    );
  } finally {
    Reflect.deleteProperty(globalThis, "chrome");
  }
});

test("Avenue scans confirmed roster course IDs even when the dropdown exposes no assignment links", async () => {
  const { avenueDateTargets, followPortal } = await import(
    "../extension/worker.js"
  );
  const base = "https://avenue.cllmcmaster.ca";
  const cfg = {
    courses: ["COMPSCI 1MD3", "COMPSCI 1JC3"],
    start: "2026-09-01",
    finish: "2026-12-31",
    discover: true,
  };
  const roster = {
    status: "visible",
    pageKind: "roster",
    title: "McMaster University",
    headings: [],
    navigation: [
      {
        title: "COMPSCI 1MD3: Introduction to Programming, 2026 Fall",
        href: base + "/d2l/home/123",
        courseHome: true,
      },
      {
        title: "COMPSCI 1JC3: Computational Thinking, 2026 Fall",
        href: base + "/d2l/home/456",
        courseHome: true,
      },
      {
        title: "COMPSCI 1MD3: Introduction to Programming, 2027 Winter",
        href: base + "/d2l/home/789",
        courseHome: true,
      },
    ],
  };
  const direct = avenueDateTargets([roster], cfg);
  assert.equal(direct.length, 4);
  assert.ok(direct.every((x) => !x.href.includes("789") && x.dateList));
  const urls: string[] = [];
  const tabs = new Map<number, string>();
  let id = 0;
  Object.defineProperty(globalThis, "chrome", {
    configurable: true,
    value: {
      storage: { local: { get: async () => ({}), set: async () => {} } },
      tabs: {
        async create({ url }: { url: string }) {
          tabs.set(++id, url);
          urls.push(url);
          return { id };
        },
        async get(id: number) {
          return { id, status: "complete", url: tabs.get(id), active: false };
        },
        async remove(id: number) {
          tabs.delete(id);
        },
      },
      scripting: {
        async executeScript({ target }: { target: { tabId: number } }) {
          const url = tabs.get(target.tabId)!;
          const u = new URL(url);
          const c = url.includes("123") ? "COMPSCI 1MD3" : "COMPSCI 1JC3";
          const dates = u.pathname.includes("/lms/");
          const content = /\/le\/(content|lessons)/.test(u.pathname);
          const contentUrl =
            base +
            (c === "COMPSCI 1MD3"
              ? "/d2l/le/content/123/Home"
              : "/d2l/le/lessons/456");
          const topicUrl =
            base +
            (c === "COMPSCI 1MD3"
              ? "/d2l/le/content/123/viewContent/555/View"
              : "/d2l/le/lessons/456/topics/555");
          return [
            {
              result: {
                status: "visible",
                pageKind: dates ? "dates" : content ? "content" : "course",
                title: content
                  ? "Content"
                  : (dates ? "Assignments - " : "Homepage - ") + c,
                headings: [],
                navigation:
                  dates || content
                    ? []
                    : [
                        {
                          title: "Content",
                          href: contentUrl,
                          courseHome: false,
                        },
                      ],
                tables: [],
                cards: [],
                materials: content
                  ? [{ title: "Assignment instructions", href: topicUrl }]
                  : [],
                datedLines: dates
                  ? ["Assignment 1\nDue on Sep 23, 2026 11:59 PM"]
                  : [],
              },
            },
          ];
        },
      },
    },
  });
  try {
    const pages = [roster];
    await followPortal(pages, cfg, "Avenue", new Set(), Date.now() + 10000);
    assert.equal(urls.filter((x) => x.includes("/lms/")).length, 4);
    assert.ok(urls.slice(0, 3).every((x) => x.includes("/lms/")));
    assert.ok(urls.every((x) => !x.includes("789")));
    const { parsePage } = await import("../extension/parser.js");
    const actual = pages.flatMap((x) => parsePage(x, cfg, "Avenue"));
    assert.equal(new Set(actual.map((x) => x.course)).size, 2);
    assert.equal(actual.filter((x) => x.type === "Material").length, 2);
  } finally {
    Reflect.deleteProperty(globalThis, "chrome");
  }
});

test("Winter roster imports classic and modern materials even when all dated lists and course menus are empty", async () => {
  const { avenueDateTargets, followPortal } = await import(
    "../extension/worker.js"
  );
  const base = "https://avenue.cllmcmaster.ca";
  const cfg = {
    courses: [],
    start: "2027-01-04",
    finish: "2027-04-22",
    discover: true,
  };
  const roster = {
    status: "visible",
    pageKind: "roster",
    title: "McMaster University",
    headings: [],
    navigation: [
      {
        title: "COMPSCI 1DM3: Introduction to Programming, 2027 Winter",
        href: base + "/d2l/home/123",
        courseHome: true,
      },
      {
        title: "MATH 1ZB3: Computational Thinking, 2027 Winter",
        href: base + "/d2l/home/456",
        courseHome: true,
      },
      {
        title: "COMPSCI 1DM3: Introduction to Programming, 2026 Fall",
        href: base + "/d2l/home/789",
        courseHome: true,
      },
    ],
  };
  const direct = avenueDateTargets([roster], cfg);
  assert.equal(direct.length, 4);
  assert.ok(direct.every((x) => !x.href.includes("789") && x.dateList));
  const urls: string[] = [];
  const tabs = new Map<number, string>();
  let id = 0;
  Object.defineProperty(globalThis, "chrome", {
    configurable: true,
    value: {
      storage: { local: { get: async () => ({}), set: async () => {} } },
      tabs: {
        async create({ url }: { url: string }) {
          tabs.set(
            ++id,
            url.replace(
              "/d2l/le/content/456/Home",
              "/d2l/le/lessons/456/units/888",
            ),
          );
          urls.push(url);
          return { id };
        },
        async get(id: number) {
          return { id, status: "complete", url: tabs.get(id), active: false };
        },
        async remove(id: number) {
          tabs.delete(id);
        },
      },
      scripting: {
        async executeScript({ target }: { target: { tabId: number } }) {
          const url = tabs.get(target.tabId)!;
          const u = new URL(url);
          const c = url.includes("123") ? "COMPSCI 1DM3" : "MATH 1ZB3";
          const dates = u.pathname.includes("/lms/");
          const content = /\/le\/(content|lessons)/.test(u.pathname);
          const topicUrl =
            base +
            (c === "COMPSCI 1DM3"
              ? "/d2l/le/content/123/viewContent/555/View"
              : "/d2l/le/lessons/456/topics/555");
          return [
            {
              result: {
                status: "visible",
                pageKind: dates ? "dates" : content ? "content" : "course",
                title: content
                  ? "Content"
                  : (dates ? "Assignments - " : "Homepage - ") + c,
                headings: [],
                navigation: [],
                tables: [],
                cards: [],
                materials: content
                  ? [
                      {
                        title:
                          c === "COMPSCI 1DM3"
                            ? "C01-C03-outline"
                            : "Lecture recordings",
                        href: topicUrl,
                      },
                    ]
                  : [],
                datedLines: [],
              },
            },
          ];
        },
      },
    },
  });
  try {
    const pages = [roster];
    await followPortal(pages, cfg, "Avenue", new Set(), Date.now() + 10000);
    assert.equal(urls.filter((x) => x.includes("/lms/")).length, 4);
    assert.ok(urls.slice(0, 3).every((x) => x.includes("/lms/")));
    assert.ok(urls.every((x) => !x.includes("789")));
    const { parsePage } = await import("../extension/parser.js");
    const actual = pages.flatMap((x) => parsePage(x, cfg, "Avenue"));
    assert.equal(new Set(actual.map((x) => x.course)).size, 2);
    assert.equal(actual.filter((x) => x.type === "Material").length, 1);
    assert.equal(actual.filter((x) => x.type === "Syllabus").length, 1);
    assert.equal(actual.length, 2);
  } finally {
    Reflect.deleteProperty(globalThis, "chrome");
  }
});

test("nine ChildsMath course listings can all be visited and interrupted scans rotate", async () => {
  const { followPortal } = await import("../extension/worker.js");
  const codes = Array.from(
    { length: 9 },
    (_, i) => "MATH 1" + String.fromCharCode(65 + i) + "A3",
  );
  const navigation = codes.map((code, i) => ({
    title: code + " W27",
    href:
      "https://www.childsmath.ca/childsa/forms/c" +
      i +
      "Stuff/student_admin.php",
    courseHome: true,
  }));
  const roster = {
    status: "visible",
    pageKind: "roster",
    title: "ChildsMath",
    navigation,
    headings: [],
  };
  const tabs = new Map<number, string>();
  const seen: string[] = [];
  let id = 0;
  const originalNow = Date.now;
  let now = 1000;
  Date.now = () => now;
  Object.defineProperty(globalThis, "chrome", {
    configurable: true,
    value: {
      storage: { local: { get: async () => ({}), set: async () => {} } },
      tabs: {
        async create({ url }: { url: string }) {
          tabs.set(++id, url);
          seen.push(url);
          now += 100;
          return { id };
        },
        async get(id: number) {
          return { id, status: "complete", url: tabs.get(id), active: false };
        },
        async remove(id: number) {
          tabs.delete(id);
        },
      },
      scripting: {
        async executeScript({ target }: { target: { tabId: number } }) {
          const url = tabs.get(target.tabId);
          const i = navigation.findIndex((n) => n.href === url);
          return [
            {
              result: {
                status: "visible",
                pageKind: "course",
                title: "Student Admin Page",
                headings: [codes[i] + " W27"],
                navigation: [],
              },
            },
          ];
        },
      },
    },
  });
  try {
    const cfg = {
      courses: codes,
      start: "2027-01-04",
      finish: "2027-04-30",
      discover: true,
      scanOffset: 0,
      scanProgress: undefined as
        | { remaining: number; nextOffset: number }
        | undefined,
    };
    await followPortal([roster], cfg, "ChildsMath", new Set(), now + 10000);
    assert.equal(new Set(seen).size, 9);
    seen.length = 0;
    const partial = [roster];
    await followPortal(partial, cfg, "ChildsMath", new Set(), now + 350);
    assert.ok(cfg.scanProgress);
    assert.ok(cfg.scanProgress.remaining > 0);
    assert.ok(cfg.scanProgress.nextOffset > 0);
    assert.ok(
      partial.some((p) => (p as { failure?: string }).failure === "scan_limit"),
    );
    const prior = new Set(seen);
    cfg.scanOffset = cfg.scanProgress.nextOffset;
    await followPortal([roster], cfg, "ChildsMath", new Set(), now + 10000);
    assert.ok(seen.some((url) => !prior.has(url)));
    assert.equal(new Set(seen).size, 9);
  } finally {
    Date.now = originalNow;
    Reflect.deleteProperty(globalThis, "chrome");
  }
});

test("05 Avenue navigation cap leaves an explicit incomplete-coverage reason", async () => {
  const { followPortal } = await import("../extension/worker.js");
  const base = "https://avenue.cllmcmaster.ca";
  const codes = Array.from(
    { length: 17 },
    (_, i) => "MATH 1" + String.fromCharCode(65 + i) + "A3",
  );
  const cfg = {
    courses: codes,
    start: "2027-01-04",
    finish: "2027-04-22",
    discover: true,
  };
  const roster = {
    status: "visible",
    pageKind: "roster",
    title: "McMaster",
    headings: [],
    navigation: codes.map((code, i) => ({
      title: code + " Winter 2027",
      href: base + "/d2l/home/" + (100 + i),
      courseHome: true,
    })),
  };
  const tabs = new Map<number, string>();
  let id = 0;
  Object.defineProperty(globalThis, "chrome", {
    configurable: true,
    value: {
      storage: { local: { get: async () => ({}), set: async () => {} } },
      tabs: {
        async create({ url }: { url: string }) {
          tabs.set(++id, url);
          return { id };
        },
        async get(id: number) {
          return { id, url: tabs.get(id), status: "complete", active: false };
        },
        async remove(id: number) {
          tabs.delete(id);
        },
      },
      scripting: {
        async executeScript({ target }: { target: { tabId: number } }) {
          const u = new URL(tabs.get(target.tabId)!);
          const org = Number(
            u.searchParams.get("ou") || u.pathname.match(/\d+/g)?.at(-1),
          );
          const c = codes[org - 100];
          const dates = u.pathname.includes("/lms/");
          return [
            {
              result: {
                status: "visible",
                pageKind: dates ? "dates" : "content",
                title: dates ? "Assignments - " + c : "Content",
                headings: [],
                datedLines: dates
                  ? ["Assignment 1\nDue on Jan 15, 2027 11:59 PM"]
                  : [],
                materials: dates
                  ? []
                  : [
                      {
                        title: "Slides",
                        href:
                          base +
                          "/d2l/le/content/" +
                          org +
                          "/viewContent/1/View",
                      },
                    ],
                navigation: [],
                coverageReasons: [],
              },
            },
          ];
        },
      },
    },
  });
  try {
    const pages: (
      | typeof roster
      | { status: string; failure: string; coverageReasons: string[] }
    )[] = [roster];
    await followPortal(pages, cfg, "Avenue", new Set(), Date.now() + 10000);
    assert.ok(
      pages.some(
        (p) =>
          "coverageReasons" in p &&
          p.coverageReasons.includes("Avenue navigation cap"),
      ),
    );
    assert.equal(tabs.size, 0);
  } finally {
    Reflect.deleteProperty(globalThis, "chrome");
  }
});
