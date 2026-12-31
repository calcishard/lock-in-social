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
  let winterPolls = 0;
  const tab = (label: string) => ({
    // Live d2l-tab custom elements expose semester names via text/title.
    innerText: "",
    textContent: "",
    getAttribute: (name: string) =>
      name === "aria-selected"
        ? String(selected === label)
        : name === "text" || name === "title"
          ? label
          : null,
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
    innerText: label,
    getAttribute: (name: string) =>
      name === "href" ? base + "/d2l/home/" + id : null,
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
          return selected === "2027 Winter" && ++winterPolls >= 3
            ? [card(829399, dm), card(826473, math)]
            : [card(123, "COMPSCI 1JC3:Computational Thinking, 2026 Fall")];
        return [];
      },
    });
    const page = await collectVisible("Avenue", true, "2027-01-04");
    assert.equal(clicks, 1);
    assert.ok(winterPolls >= 3);
    assert.equal(page.selectedTerm, "2027 Winter");
    assert.deepEqual(page.availableTerms, ["2026 Fall", "2027 Winter"]);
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

test("Winter course outline filenames are imported as syllabus links from the actual classic content layout", async () => {
  const base = "https://avenue.cllmcmaster.ca";
  const cleanup = fixture(
    base + "/d2l/le/content/123/Home",
    "Content - COMPSCI 1DM3:Discrete Mathematics for Computer Science",
    {
      "a[href]": [
        anchor(
          base + "/d2l/le/content/123/viewContent/456/View",
          "C01-C03-outline",
          true,
        ),
        anchor(
          base + "/d2l/le/content/123/viewContent/457/View",
          "C02-C04-outline",
          true,
        ),
      ],
    },
  );
  try {
    const page = await collectVisible("Avenue");
    const cfg = {
      courses: ["COMPSCI 1DM3"],
      start: "2027-01-04",
      finish: "2027-04-30",
    };
    const items = parsePage(
      { ...page, verifiedCourse: "COMPSCI 1DM3" },
      cfg,
      "Avenue",
    );
    assert.deepEqual(
      items.map((x) => [x.title, x.type, x.course]),
      [
        ["C01-C03-outline", "Syllabus", "COMPSCI 1DM3"],
        ["C02-C04-outline", "Syllabus", "COMPSCI 1DM3"],
      ],
    );
  } finally {
    cleanup();
  }
});

test("Modern Lessons reads same-origin visible iframe topic links and rejects cross-course, external and hidden targets", async () => {
  const base = "https://avenue.cllmcmaster.ca";
  const link = (path: string, name: string, shown = true) =>
    anchor(base + path, name, shown);
  const frame = (origin: string, links: unknown[]) => ({
    getClientRects: () => [1],
    contentDocument: {
      location: { origin },
      querySelectorAll: (s: string) => (s === "a[href]" ? links : []),
    },
  });
  const cleanup = fixture(base + "/d2l/le/lessons/123/units/789", "Content", {
    iframe: [
      frame(base, [
        link("/d2l/le/lessons/123/topics/456", "Lecture recordings"),
        link("/d2l/le/lessons/123/topics/457", "Lecture notes"),
        link("/d2l/le/lessons/999/topics/458", "Other course"),
        link("/d2l/le/lessons/123/topics/459", "Hidden", false),
        link("/d2l/lms/quizzing/user/quiz_attempt.d2l?ou=123", "Start attempt"),
      ]),
      frame("https://example.com", [
        link("/d2l/le/lessons/123/topics/999", "Unsafe frame"),
      ]),
    ],
  });
  try {
    const page = await collectVisible("Avenue");
    assert.deepEqual(
      page.materials?.map((x) => x.title),
      ["Lecture recordings", "Lecture notes"],
    );
    const items = parsePage(
      { ...page, verifiedCourse: "COMPSCI 1DM3" },
      { courses: ["COMPSCI 1DM3"], start: "2027-01-04", finish: "2027-04-30" },
      "Avenue",
    );
    assert.equal(items.length, 2);
  } finally {
    cleanup();
  }
});

test("ChildsMath recognizes the named dates component and reads the winter Important Dates list", async () => {
  const base = "https://www.childsmath.ca/childsa/forms/1zStuff/announce.php";
  const links = [
    anchor(base + "?comp=dates", "Important Dates", true),
    anchor(base + "?comp=answers", "Important Dates", true),
    anchor(base + "?comp=dates&token=hidden", "Important Dates", true),
  ];
  const dates = [
    "January 15th",
    "January 22nd",
    "January 29th",
    "February 5th",
    "February 26th",
    "March 5th",
    "March 12th",
    "March 26th",
    "April 2nd",
  ];
  const rows = dates
    .map(
      (d, i) =>
        "Assignment #" +
        (i + 1) +
        ": 11:59pm on Friday " +
        d +
        ", 2027 (" +
        (i < 7 ? "EST" : "EDT") +
        ")",
    )
    .concat([
      "Test #1: Tuesday February 9th, 2027",
      "Test #2: Tuesday March 16th, 2027",
    ]);
  const panel = {
    innerText:
      "ChildsMath Math 1AA3/1ZB3 W27\nImportant Dates\nAssignment Due Dates\n" +
      rows.join("\n"),
    getClientRects: () => [1],
    querySelectorAll: (s: string) =>
      s === "li"
        ? rows.map((innerText) => ({
            innerText,
            getClientRects: () => [1],
          }))
        : [],
  };
  const cleanup = fixture(
    base,
    "Course Information",
    { "a[href]": links },
    panel,
  );
  try {
    const page = await collectVisible("ChildsMath");
    assert.deepEqual(
      page.navigation?.map((x) => x.href),
      [base + "?comp=dates"],
    );
    const cfg = {
      courses: ["MATH 1ZB3"],
      start: "2027-01-04",
      finish: "2027-04-22",
    };
    const items = parsePage(page, cfg, "ChildsMath");
    assert.equal(items.length, 11);
    assert.equal(
      items.filter((x) => x.type === "Assignment" && x.time === "23:59").length,
      9,
    );
    assert.deepEqual(
      items.filter((x) => x.type === "Test").map((x) => [x.date, x.time]),
      [
        ["2027-02-09", ""],
        ["2027-03-16", ""],
      ],
    );
    assert.equal(new Set(items.map((x) => x.sourceId)).size, 11);
    assert.equal(
      items.every((x) => x.course === "MATH 1ZB3"),
      true,
    );
  } finally {
    cleanup();
  }
});

test("ChildsMath parses released assignment headers from the admin page without opening coursework", async () => {
  const base = "https://www.childsmath.ca/childsa/forms/1zStuff/";
  const row = (n: number, due: string, shown = true) => {
    const label = "Assignment #" + n;
    const parent = {
      innerText: label + " (Due date: " + due + ")",
      className: "assignment-link",
      getClientRects: () => (shown ? [1] : []),
    };
    return {
      ...anchor(base + "assignment.php?assign=" + n, label, shown),
      parentElement: parent,
    };
  };
  const first = row(1, "11:59pm on Friday January 15");
  const second = row(2, "11:59pm on Friday January 22");
  const cleanup = fixture(
    base + "student_admin.php?Term=0",
    "Student Admin Page",
    {
      "a[href]": [first, second, row(3, "11:59pm on Friday January 29", false)],
      "h1,h2,h3,h4,[role=heading],strong,b": [
        {
          innerText: "Assignment #4",
          textContent: "Assignment #4",
          getClientRects: () => [1],
        },
      ],
      "h1,h2,h3,[role=heading],d2l-navigation-course-selector": [
        {
          innerText: "Math 1AA3/1ZB3 W27",
          getClientRects: () => [1],
        },
      ],
    },
  );
  try {
    const page = await collectVisible("ChildsMath");
    assert.deepEqual(page.datedLines, [
      "Assignment #1: 11:59pm on Friday January 15",
      "Assignment #2: 11:59pm on Friday January 22",
    ]);
    assert.deepEqual(page.navigation, []);
    const cfg = {
      courses: ["MATH 1ZB3"],
      start: "2027-01-04",
      finish: "2027-04-22",
    };
    const items = parsePage(page, cfg, "ChildsMath");
    assert.deepEqual(
      items.map((i) => [i.title, i.date, i.time]),
      [
        ["Assignment #1", "2027-01-15", "23:59"],
        ["Assignment #2", "2027-01-22", "23:59"],
      ],
    );
    const listed = parsePage(
      {
        ...page,
        pageKind: "dates",
        datedLines: [
          "Assignment #1: 11:59pm on Friday January 15th, 2027 (EST)",
          "Assignment #2: 11:59pm on Friday January 22nd, 2027 (EST)",
        ],
      },
      cfg,
      "ChildsMath",
    );
    assert.deepEqual(items, listed);
    assert.equal(
      parsePage(
        page,
        { ...cfg, start: "2026-09-01", finish: "2026-12-31" },
        "ChildsMath",
      ).length,
      0,
    );
  } finally {
    cleanup();
  }
});

test("ChildsMath retains ordinary information links and rejects unrelated or session-bearing links", async () => {
  const info = "https://www.childsmath.ca/childsa/forms/1zStuff/announce.php";
  const cleanup = fixture(
    info + "?comp=dates",
    "Course Information",
    {
      "a[href]": [
        anchor(info + "?comp=1", "Course Outline", true),
        anchor(info + "?comp=2", "Lecture Schedule", true),
        anchor(info + "?comp=4", "9th Edition Suggested Problems", true),
        anchor(info + "?comp=1&token=123", "Course Outline", true),
        anchor(
          info.replace("1zStuff", "1bStuff") + "?comp=1",
          "Course Outline",
          true,
        ),
        anchor(
          info.replace("announce.php", "assignment.php"),
          "Course Outline",
          true,
        ),
      ],
    },
    {
      innerText:
        "Math 1AA3/1ZB3 W27\nImportant Dates\nAssignment #1: 11:59pm on Friday January 15th, 2027 (EST)",
      getClientRects: () => [1],
      querySelectorAll: () => [],
    },
  );
  try {
    const page = await collectVisible("ChildsMath");
    assert.deepEqual(
      page.materials?.map((x) => x.href),
      [info + "?comp=1", info + "?comp=2", info + "?comp=4"],
    );
    const items = parsePage(
      page,
      { courses: ["MATH 1ZB3"], start: "2027-01-04", finish: "2027-04-22" },
      "ChildsMath",
    );
    assert.equal(items.filter((x) => x.type === "Syllabus").length, 1);
    assert.equal(items.filter((x) => x.type === "Material").length, 2);
    assert.equal(
      items.find((x) => x.type === "Assignment")?.date,
      "2027-01-15",
    );
  } finally {
    cleanup();
  }
});

test("Mosaic instructions with a term heading are not a signed-in timetable", async () => {
  const url = "https://timetabletooutlook.mcmaster.ca/";
  const cleanup = fixture(url, "My Timetable To Outlook", {
    "h1,h2,h3,[role=heading],d2l-navigation-course-selector": [
      anchor("", "Your Timetable - 2026 Fall Term", true),
    ],
    "button,[role=button],a[href]": [anchor("", "Sign In", true)],
  });
  try {
    const page = await collectVisible("Mosaic");
    assert.equal(page.status, "sign_in");
  } finally {
    cleanup();
  }
});

test("Avenue rejects assessment detail and unknown listing query selectors", async () => {
  for (const route of [
    "/d2l/lms/quizzing/quizzing.d2l?ou=123&qi=22",
    "/d2l/le/content/123/viewContent/456/View",
    "/d2l/lms/dropbox/user/folder_submit_files.d2l?ou=123",
  ]) {
    const cleanup = fixture(
      "https://avenue.cllmcmaster.ca" + route,
      "Assessment",
      {},
    );
    try {
      assert.equal((await collectVisible("Avenue")).status, "unavailable");
    } finally {
      cleanup();
    }
  }
});
