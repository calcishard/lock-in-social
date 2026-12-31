import assert from "node:assert/strict";
import test from "node:test";
import { collectVisible } from "../extension/collector.js";
import { parsePage } from "../extension/parser.js";

// Minimal rendered DOM fixture. Exercise the real collector rather than
// supplying pre-extracted rows to the parser.
function fixture(
  url: string,
  title: string,
  selectors: Record<string, unknown[]>,
  panel: unknown = null,
) {
  const document = {
    title,
    querySelectorAll: (s: string) => selectors[s] || [],
    querySelector: (s: string) => (s === "#column2" ? panel : null),
  };
  for (const [name, value] of Object.entries({
    document,
    location: new URL(url),
    getComputedStyle: () => ({ visibility: "visible" }),
  }))
    Object.defineProperty(globalThis, name, { value, configurable: true });
  return () => {
    for (const name of ["document", "location", "getComputedStyle"])
      Reflect.deleteProperty(globalThis, name);
  };
}
function anchor(href: string, label: string, shown: boolean) {
  return {
    href,
    innerText: shown ? label : "",
    textContent: label,
    getAttribute: (s: string) =>
      s === "aria-label" ? label : s === "href" ? href : null,
    getClientRects: () => (shown ? [1] : []),
  };
}
test("Avenue reads ordinary closed menu links only for current course, never assessment attempts", async () => {
  const base = "https://avenue.cllmcmaster.ca";
  const cleanup = fixture(base + "/d2l/home/123", "Homepage - COMPSCI 1MD3", {
    "a[href]": [
      anchor(
        base + "/d2l/lms/dropbox/dropbox.d2l?ou=123",
        "Assignments",
        false,
      ),
      anchor(base + "/d2l/lms/quizzing/quizzing.d2l?ou=123", "Quizzes", false),
      anchor(
        base + "/d2l/lms/dropbox/dropbox.d2l?ou=999",
        "Assignments",
        false,
      ),
      anchor(
        base + "/d2l/lms/dropbox/user/folder_submit_files.d2l?ou=123",
        "Assignments",
        false,
      ),
    ],
  });
  try {
    const page = await collectVisible("Avenue");
    assert.equal(page.status, "visible");
    assert.deepEqual(
      page.navigation?.map((x) => x.href),
      [
        base + "/d2l/lms/dropbox/dropbox.d2l?ou=123",
        base + "/d2l/lms/quizzing/quizzing.d2l?ou=123",
      ],
    );
  } finally {
    cleanup();
  }
});
test("ChildsMath reads labelled plain-text rows even when no list elements are present", async () => {
  const panel = {
    innerText:
      "childsmath Math 1A03/1ZA3 F26\nImportant Dates\nAssignment Due Dates\nAssignment #1: 11:59pm on Friday September 25th, 2026 (EDT)\nTest Dates\nTest #1: Monday October 26th, 2026",
    getClientRects: () => [1],
    querySelectorAll: () => [],
  };
  const cleanup = fixture(
    "https://www.childsmath.ca/childsa/forms/1zStuff/announce.php",
    "Course Information",
    {},
    panel,
  );
  try {
    const page = await collectVisible("ChildsMath");
    assert.equal(page.datedLines?.length, 2);
    const items = parsePage(
      page,
      { courses: ["MATH 1ZA3"], start: "2026-09-01", finish: "2026-12-31" },
      "ChildsMath",
    );
    assert.equal(items.length, 2);
    assert.equal(items[0].date, "2026-09-25");
  } finally {
    cleanup();
  }
});

test("Avenue selects the configured winter term and reads full accessible roster labels", async () => {
  const base = "https://avenue.cllmcmaster.ca";
  let selected = "2026 Fall";
  let clicks = 0;
  const tab = (label: string) => ({
    innerText: label,
    getAttribute: (name: string) =>
      name === "aria-selected" ? String(selected === label) : null,
    getClientRects: () => [1],
    click: () => {
      selected = label;
      clicks++;
    },
  });
  const fall = tab("2026 Fall");
  const winter = tab("2027 Winter");
  const math =
    "MATH 1AA3:All Sections of Math 1AA3 and 1ZB3 - MATH 1ZB3, MATH_1AA3_kimg68_2271, 2027 Winter";
  const dm =
    "COMPSCI 1DM3:Discrete Mathematics for Computer Science, COMPSCI_1DM3_doliskaj_2271, 2027 Winter";
  const card = (id: number, label: string) => ({
    ...anchor(base + "/d2l/home/" + id, label, true),
    innerText: label.split(":")[0],
  });
  const cleanup = fixture(
    base + "/d2l/home",
    "Homepage - McMaster University",
    {},
  );
  try {
    const doc = globalThis.document;
    Object.defineProperty(doc, "querySelectorAll", {
      value: (selector: string) => {
        if (selector === '[role="tab"],d2l-tab') return [fall, winter];
        if (
          selector ===
          '[aria-selected="true"],[aria-current="true"],d2l-tab[selected]'
        )
          return [selected === "2027 Winter" ? winter : fall];
        if (selector === "a[href]")
          return selected === "2027 Winter"
            ? [card(829399, dm), card(826473, math)]
            : [card(123, "COMPSCI 1JC3:Computational Thinking, 2026 Fall")];
        return [];
      },
    });
    const page = await collectVisible("Avenue", true, "2027-01-04");
    assert.equal(clicks, 1);
    assert.equal(page.selectedTerm, "2027 Winter");
    assert.deepEqual(
      page.navigation?.map((x) => x.title),
      [dm, math],
    );
    const { discoverPage, navigationTargets, course } = await import(
      "../extension/parser.js"
    );
    const cfg = {
      courses: [],
      discover: true,
      start: "2027-01-04",
      finish: "2027-04-30",
    };
    assert.deepEqual(discoverPage(page, cfg, "Avenue"), [
      "COMPSCI 1DM3",
      "MATH 1ZB3",
    ]);
    assert.equal(navigationTargets(page, cfg, "Avenue").length, 2);
    assert.equal(
      course("Math 1AA3/1ZB3 W27", { ...cfg, courses: ["MATH 1ZB3"] }),
      "MATH 1ZB3",
    );
    assert.equal(course("Math 1AA3/1ZB3 W27", cfg), "");
    assert.equal(course(math, { ...cfg, excludedCourses: ["MATH 1ZB3"] }), "");
    assert.equal(
      course(math, { ...cfg, courses: ["MATH 1AA3"], discover: false }),
      "",
    );
    assert.equal(
      course(math, { ...cfg, courses: ["MATH 1AA3", "MATH 1ZB3"] }),
      "MATH 1ZB3",
    );
  } finally {
    cleanup();
  }
});

test("Avenue collects classic and modern material links without following assessment attempts or other courses", async () => {
  const base = "https://avenue.cllmcmaster.ca";
  const cleanup = fixture(base + "/d2l/le/lessons/123", "Content", {
    "a[href]": [
      anchor(
        base + "/d2l/le/lessons/123/topics/456",
        "Practice exam guide",
        true,
      ),
      anchor(
        base + "/d2l/le/content/123/viewContent/457/View",
        "Assignment instructions",
        true,
      ),
      anchor(base + "/d2l/le/lessons/999/topics/456", "Other course", true),
      anchor(
        base + "/d2l/lms/quizzing/user/quiz_attempt.d2l?ou=123",
        "Start attempt",
        true,
      ),
      anchor("https://example.com/homework", "External homework", true),
    ],
  });
  try {
    const page = await collectVisible("Avenue");
    assert.deepEqual(
      page.materials?.map((x) => x.title),
      ["Practice exam guide", "Assignment instructions"],
    );
    const results = parsePage(
      { ...page, verifiedCourse: "CHEMENG 3L03" },
      { courses: ["CHEMENG 3L03"], start: "2027-01-01", finish: "2027-04-30" },
      "Avenue",
    );
    assert.deepEqual(
      results.map((x) => x.type),
      ["Material", "Material"],
    );
  } finally {
    cleanup();
  }
});
