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
