import assert from "node:assert/strict";
import test from "node:test";
import { ingestCompanion, stableLink } from "@/app/sync/companion";
import {
  parsePage,
  parseDate,
  discoverPage,
  navigationTargets,
} from "../extension/parser.js";
import { valid } from "@/app/planner/validation";
import { createDelta, applyDelta } from "@/app/planner/delta";
import { semester } from "./semester";
const config = {
  courses: ["COMPSCI 1DM3"],
  start: "2027-01-04",
  finish: "2027-04-30",
  zone: "America/Toronto",
};
const base = () => ({
  ...semester(),
  courses: config.courses,
  names: [""],
  times: ["09:00"],
});
const row = (s: string) => ({ text: s });
const page = {
  status: "visible",
  title: "COMPSCI 1DM3 Winter 2027 Assignments",
  headings: [],
  cards: [],
  materials: [],
  tables: [
    {
      headers: ["Assignment", "Release date", "Due date"],
      rows: [
        [row("Assignment 1"), row("Jan 5, 2027"), row("Jan 22, 2027 11:59 PM")],
      ],
    },
  ],
};

test("Avenue explicit due and release dates are distinguished", () => {
  const [record] = parsePage(page, config, "Avenue");
  assert.equal(record.course, "COMPSCI 1DM3");
  assert.equal(record.date, "2027-01-22");
  assert.equal(record.time, "23:59");
  assert.equal(
    "assigned" in record ? record.assigned : undefined,
    "2027-01-05",
  );
  assert.equal(
    parsePage(
      { ...page, title: "COMPSCI 1DM3 Fall 2026 Assignments" },
      config,
      "Avenue",
    ).length,
    0,
  );
});
test("ambiguous, invalid and out-of-term dates are rejected", () => {
  assert.equal(parseDate("Jan 22", config, false), null);
  assert.equal(parseDate("Feb 30, 2027", config, true), null);
  assert.equal(parseDate("Jan 22, 2027 and Jan 23, 2027", config, true), null);
  assert.equal(parseDate("Jan 22, 2026", config, true), null);
});
test("Mosaic expands dated weekdays only; clips to planner term", () => {
  const grid = {
    status: "visible",
    title: "Winter 2027 timetable",
    headings: [],
    cards: [],
    materials: [],
    tables: [
      {
        headers: [
          "Course",
          "Start date",
          "End date",
          "Days",
          "Start time",
          "End time",
          "Room",
          "Component",
        ],
        rows: [
          [
            row("COMPSCI 1DM3"),
            row("2027-01-04"),
            row("2027-01-10"),
            row("MoWeFr"),
            row("16:30"),
            row("17:20"),
            row("Hamilton Hall 109"),
            row("Lecture"),
          ],
        ],
      },
    ],
  };
  const records = parsePage(grid, config, "Mosaic");
  assert.deepEqual(
    records.map((x) => x.date),
    ["2027-01-04", "2027-01-06", "2027-01-08"],
  );
  assert.equal(
    "room" in records[0] ? records[0].room : undefined,
    "Hamilton Hall 109",
  );
});
test("ChildsMath visible table uses the same date and course guards", () => {
  const records = parsePage(
    { ...page, title: "COMPSCI 1DM3 Winter 2027 Important Dates" },
    config,
    "ChildsMath",
  );
  assert.equal(records.length, 1);
  assert.equal(records[0].date, "2027-01-22");
});
test("server companion is idempotent, holds changes, excludes other courses and preserves progress", () => {
  const data = base();
  const records = parsePage(page, config, "Avenue");
  const first = ingestCompanion(data, [
    { source: "Avenue", outcome: "partial", items: records },
  ]);
  assert.equal(first.receipts[0].added, 1);
  first.data.items[0].status = "Started";
  const second = ingestCompanion(first.data, [
    { source: "Avenue", outcome: "partial", items: records },
  ]);
  assert.equal(second.changed, false);
  const changed = ingestCompanion(first.data, [
    {
      source: "Avenue",
      outcome: "partial",
      items: [{ ...records[0], date: "2027-01-23" }],
    },
  ]);
  assert.equal(changed.receipts[0].held, 1);
  assert.equal(changed.data.items[0].status, "Started");
  const other = ingestCompanion(data, [
    {
      source: "Avenue",
      outcome: "partial",
      items: [{ ...records[0], course: "MATH 1ZB3" }],
    },
  ]);
  assert.equal(other.receipts[0].skipped, 1);
});
test("source links reject tokens, login paths and other domains", () => {
  assert.equal(
    stableLink(
      "https://avenue.cllmcmaster.ca/d2l/le/content/23/Home",
      "Avenue",
    ),
    "https://avenue.cllmcmaster.ca/d2l/le/content/23/Home",
  );
  for (const url of [
    "https://avenue.cllmcmaster.ca/d2l/home/23?token=abc",
    "https://www.childsmath.ca/login",
    "https://evil.example/",
  ])
    assert.throws(() => stableLink(url, "Avenue"));
});

test("actual Outlook export headers and multi-pattern cells import distinct timetable meetings", () => {
  const exportPage = {
    ...page,
    title: "My Timetable To Outlook",
    headings: ["Your Timetable - 2027 Winter Term"],
    tables: [
      {
        headers: [
          "Course Details",
          "Section",
          "Start Date",
          "End Date",
          "Start Time",
          "End Time",
          "Location",
          "Frequency",
          "Export This?",
        ],
        rows: [
          [
            row("COMPSCI 1DM3 - Discrete Mathematics"),
            row("C02"),
            row("2027-01-04\n2027-01-04"),
            row("2027-01-10\n2027-01-10"),
            row("16:30:00\n09:30:00"),
            row("17:20:00\n10:20:00"),
            row("HH 109\nHH 109"),
            row("M W\nF"),
            row(""),
          ],
        ],
      },
    ],
  };
  const records = parsePage(exportPage, config, "Mosaic");
  assert.equal(records.length, 3);
  assert.deepEqual(
    records.map((x) => x.time),
    ["16:30", "16:30", "09:30"],
  );
  const result = ingestCompanion(base(), [
    { source: "Mosaic", outcome: "partial", items: records },
  ]);
  assert.equal(result.receipts[0].added, 3);
  assert.equal(
    parsePage(
      { ...exportPage, headings: ["Your Timetable - 2026 Fall Term"] },
      config,
      "Mosaic",
    ).length,
    0,
  );
});

test("weekly grid uses only visible dates and requires a confirmed term if year is absent", () => {
  const grid = {
    ...page,
    title: "My Class Schedule",
    headings: ["2027 Winter Term"],
    tables: [],
    grid: [
      {
        day: "Monday Jan 4",
        text: "COMPSCI 1DM3 - C02 Lecture 4:30PM - 5:20PM Hamilton Hall 109",
      },
    ],
  };
  const records = parsePage(grid, config, "Mosaic");
  assert.equal(records.length, 1);
  assert.equal(records[0].date, "2027-01-04");
  assert.equal(records[0].time, "16:30");
  assert.equal(
    parsePage({ ...grid, headings: [] }, config, "Mosaic").length,
    0,
  );
});

test("Avenue row headers contain names and Due on dates with no due-date column", () => {
  const sample = {
    ...page,
    title: "Assignments - COMPSCI 1DM3 - McMaster University",
    headings: [],
    tables: [],
    datedLines: [
      "Assignment 1\nDue on Jan 22, 2027 11:59 PM",
      "Exercises 02\nDue on Feb 5, 2027 11:59 PM",
      "Undated assignment",
    ],
  };
  const records = parsePage(sample, config, "Avenue");
  assert.equal(records.length, 2);
  assert.equal(records[0].date, "2027-01-22");
  assert.equal(records[0].time, "23:59");
  assert.equal(records[1].title, "Exercises 02");
  assert.equal(
    parsePage(
      { ...sample, datedLines: ["Assignment 1\nDue on Nov 15, 2026 11:59 PM"] },
      config,
      "Avenue",
    ).length,
    0,
  );
});

test("ChildsMath important dates list matches shared course label and term", () => {
  const mathConfig = { ...config, courses: ["MATH 1ZB3"] };
  const sample = {
    ...page,
    title: "Course Information",
    headings: ["Assignment Due Dates", "Test Dates", "Math 1AA3/1ZB3 W27"],
    tables: [],
    datedLines: [
      "Assignment #1: 11:59pm on Friday January 22nd, 2027 (EST)",
      "Test #1: Monday February 22nd, 2027",
      "Assignment #2: TBA",
    ],
  };
  const records = parsePage(sample, mathConfig, "ChildsMath");
  assert.equal(records.length, 2);
  assert.equal(records[0].course, "MATH 1ZB3");
  assert.equal(records[0].time, "23:59");
  assert.equal(records[1].type, "Test");
  assert.equal(records[1].time, "");
  assert.equal(
    parsePage(
      { ...sample, headings: ["Math 1AA3/1ZB3 W26"] },
      mathConfig,
      "ChildsMath",
    ).length,
    0,
  );
  assert.equal(parsePage(sample, config, "ChildsMath").length, 0);
});

const discoverConfig = { ...config, courses: [], discover: true };
const blank = () => ({
  ...base(),
  courses: [],
  names: [],
  times: [],
  autoCourses: true,
});
test("new user saves a semester without manually adding courses", () => {
  assert.equal(valid(blank()), true);
  assert.equal(valid({ ...blank(), autoCourses: false }), false);
  assert.equal(
    applyDelta(base(), createDelta(base(), { ...base(), autoCourses: true }))
      ?.autoCourses,
    true,
  );
});
test("Avenue creates a course from a verified in-term deadline and repeats safely", () => {
  const items = parsePage(page, discoverConfig, "Avenue");
  assert.equal(items.length, 1);
  const first = ingestCompanion(blank(), [
    { source: "Avenue", outcome: "partial", items },
  ]);
  assert.deepEqual(first.data.courses, ["COMPSCI 1DM3"]);
  assert.equal(first.receipts[0].coursesAdded, 1);
  assert.equal(first.receipts[0].added, 1);
  assert.equal(valid(first.data), true);
  const second = ingestCompanion(first.data, [
    { source: "Avenue", outcome: "partial", items },
  ]);
  assert.equal(second.changed, false);
  assert.equal(second.receipts[0].coursesAdded, 0);
  const wrong = ingestCompanion(blank(), [
    {
      source: "Avenue",
      outcome: "partial",
      items: [{ ...items[0], date: "2026-11-01" }],
    },
  ]);
  assert.equal(wrong.data.courses.length, 0);
});
test("Avenue discovers courses even without assignments from selected term links", () => {
  const listing = {
    ...page,
    title: "My Home",
    headings: [],
    selectedTerm: "Winter 2027",
    navigation: [
      {
        courseHome: true,
        title: "COMPSCI 1DM3",
        href: "https://avenue.mcmaster.ca/d2l/home/11",
      },
      {
        courseHome: true,
        title: "COMPSCI 1MD3 Fall 2026",
        href: "https://avenue.mcmaster.ca/d2l/home/12",
      },
      {
        courseHome: true,
        title: "COMPSCI 1XC3 Winter 2027",
        href: "https://avenue.mcmaster.ca/d2l/home/13",
      },
    ],
  };
  const courses = discoverPage(listing, discoverConfig, "Avenue");
  assert.deepEqual(courses, ["COMPSCI 1DM3", "COMPSCI 1XC3"]);
  const result = ingestCompanion(blank(), [
    { source: "Avenue", outcome: "partial", items: [], courses },
  ]);
  assert.equal(result.changed, true);
  assert.deepEqual(result.data.courses, courses);
  assert.equal(result.data.items.length, 0);
  assert.equal(valid(result.data), true);
});
test("Mosaic discovers a named online course with no meeting time", () => {
  const schedule = {
    ...page,
    title: "Your Timetable - 2027 Winter Term",
    headings: [],
    tables: [
      {
        headers: [
          "Course Details",
          "Start Date",
          "End Date",
          "Start Time",
          "End Time",
        ],
        rows: [
          [
            row("CMST 1A03 - Introduction to Communication"),
            row("2027-01-04"),
            row("2027-04-01"),
            row(""),
            row(""),
          ],
        ],
      },
    ],
  };
  assert.deepEqual(discoverPage(schedule, discoverConfig, "Mosaic"), [
    "CMST 1A03",
  ]);
  assert.deepEqual(
    discoverPage(
      { ...schedule, title: "Your Timetable - 2026 Fall Term" },
      discoverConfig,
      "Mosaic",
    ),
    [],
  );
});
test("discovery never guesses shared ChildsMath courses or re-adds excluded subjects", () => {
  const shared = {
    ...page,
    title: "Course Information",
    headings: ["Math 1AA3/1ZB3 W27"],
    tables: [],
    datedLines: ["Assignment #1: January 22, 2027 11:59pm"],
  };
  assert.equal(parsePage(shared, discoverConfig, "ChildsMath").length, 0);
  assert.equal(
    parsePage(
      shared,
      { ...discoverConfig, courses: ["MATH 1ZB3"] },
      "ChildsMath",
    )[0].course,
    "MATH 1ZB3",
  );
  assert.equal(
    parsePage(
      page,
      { ...discoverConfig, excludedCourses: ["COMPSCI 1DM3"] },
      "Avenue",
    ).length,
    0,
  );
  const old = { ...base(), autoCourses: true, excluded: [0] };
  const r = ingestCompanion(old, [
    {
      source: "Avenue",
      outcome: "partial",
      items: parsePage(page, discoverConfig, "Avenue"),
      courses: ["COMPSCI 1DM3"],
    },
  ]);
  assert.equal(r.changed, false);
});

test("Avenue follows actual course cards despite unrelated mixed-term homepage news", () => {
  const fall = {
    ...config,
    courses: ["COMPSCI 1MD3", "MATH 1ZA3"],
    start: "2026-09-01",
    finish: "2026-12-31",
    discover: true,
  };
  const listing = {
    ...page,
    title: "McMaster University",
    headings: [
      "Congratulations, Fall 2026 graduands!",
      "Winter 2027 student nominations",
    ],
    navigation: [
      {
        courseHome: true,
        title:
          "COMPSCI 1MD3:Introduction to Programming, COMPSCI_1MD3_example_2269, 2026 Fall",
        href: "https://avenue.mcmaster.ca/d2l/home/11",
      },
      {
        courseHome: true,
        title:
          "MATH 1A03:All Sections of Math 1A03 and 1ZA3, MATH_1A03_example_2269, 2026 Fall",
        href: "https://avenue.mcmaster.ca/d2l/home/12",
      },
      {
        courseHome: true,
        title: "COMPSCI 1DM3, 2027 Winter",
        href: "https://avenue.mcmaster.ca/d2l/home/13",
      },
    ],
  };
  assert.deepEqual(
    navigationTargets(listing, fall, "Avenue").map(
      (x: { href: string }) => x.href,
    ),
    listing.navigation.slice(0, 2).map((x) => x.href),
  );
  assert.deepEqual(discoverPage(listing, fall, "Avenue"), [
    "COMPSCI 1MD3",
    "MATH 1ZA3",
  ]);
  const menu = {
    ...page,
    title: "COMPSCI 1MD3:Introduction to Programming",
    headings: ["Winter 2027 news"],
    navigation: [
      {
        courseHome: false,
        title: "Assignments",
        href: "https://avenue.mcmaster.ca/d2l/lms/dropbox/dropbox.d2l?ou=11",
      },
    ],
  };
  assert.equal(navigationTargets(menu, fall, "Avenue").length, 1);
});
test("ChildsMath follows only the matching term's course information from student admin", () => {
  const fall = {
    ...config,
    courses: ["MATH 1ZA3", "MATH 1B03"],
    start: "2026-09-01",
    finish: "2026-12-31",
    discover: true,
  };
  const intro = {
    ...page,
    title: "childsmath Intro Page",
    headings: [],
    navigation: [
      {
        courseHome: true,
        title: "Math 1A03/1ZA3 F26",
        href: "https://www.childsmath.ca/childsa/forms/1zStuff/student_admin.php?Term=0",
      },
      {
        courseHome: true,
        title: "Math 1AA3/1ZB3 W27",
        href: "https://www.childsmath.ca/childsa/forms/1zStuff/student_admin.php?Term=1",
      },
      {
        courseHome: true,
        title: "Math 1B03 F26",
        href: "https://www.childsmath.ca/childsa/forms/1bStuff/student_admin.php",
      },
    ],
  };
  assert.deepEqual(
    navigationTargets(intro, fall, "ChildsMath").map(
      (x: { title: string }) => x.title,
    ),
    ["Math 1A03/1ZA3 F26", "Math 1B03 F26"],
  );
  const admin = {
    ...page,
    title: "Student Admin Page",
    headings: ["Math 1A03/1ZA3 F26"],
    navigation: [
      {
        courseHome: false,
        title: "Course Information",
        href: "https://www.childsmath.ca/childsa/forms/1zStuff/announce.php",
      },
    ],
  };
  assert.equal(navigationTargets(admin, fall, "ChildsMath").length, 1);
  assert.equal(
    navigationTargets(
      { ...admin, headings: ["Math 1AA3/1ZB3 W27"] },
      fall,
      "ChildsMath",
    ).length,
    0,
  );
  assert.equal(
    parsePage(
      {
        ...admin,
        title: "Course Information",
        tables: [],
        datedLines: ["Assignment #1: 11:59pm on Friday September 25th, 2026"],
      },
      fall,
      "ChildsMath",
    )[0].course,
    "MATH 1ZA3",
  );
});

test("Avenue uses confirmed listing course, not unrelated global navigation headings", () => {
  const fall = {
    ...config,
    courses: ["COMPSCI 1JC3", "COMPSCI 1MD3", "INNOVATE 1X03"],
    start: "2026-09-01",
    finish: "2026-12-31",
  };
  const listing = {
    ...page,
    title:
      "Assignments - COMPSCI 1JC3: Introduction to Computational Thinking - McMaster University",
    pageKind: "dates",
    verifiedCourse: "COMPSCI 1JC3",
    headings: [
      "Assignments",
      "COMPSCI 1MD3 Fall 2026",
      "INNOVATE 1X03",
      "Winter 2027",
    ],
    selectedTerm: "Winter 2027",
    tables: [],
    datedLines: [
      "Bio Sheets\nDue on Oct 11, 2026 11:59 PM",
      "Exercises 01\nDue on Sep 20, 2026 11:59 PM",
    ],
  };
  const records = parsePage(listing, fall, "Avenue");
  assert.equal(records.length, 2);
  assert.ok(records.every((x) => x.course === "COMPSCI 1JC3"));
  assert.equal(
    parsePage({ ...listing, verifiedCourse: "COMPSCI 1MD3" }, fall, "Avenue")
      .length,
    0,
  );
  assert.equal(
    parsePage(
      { ...listing, title: listing.title + " Winter 2027" },
      fall,
      "Avenue",
    ).length,
    0,
  );
  assert.equal(
    parsePage(
      { ...listing, datedLines: ["Old work\nDue on Oct 11, 2025 11:59 PM"] },
      fall,
      "Avenue",
    ).length,
    0,
  );
  assert.equal(
    parsePage(
      {
        ...listing,
        datedLines: [
          "Work\nDue on Oct 11, 2026 11:59 PM\nAvailable until Oct 12, 2026 11:59 PM",
        ],
      },
      fall,
      "Avenue",
    )[0].date,
    "2026-10-11",
  );
});

test("withdrawn deadline is persisted when no coursework changed", () => {
  const report = (date: string) =>
    ingestCompanion(current, [
      {
        source: "Avenue",
        outcome: "partial",
        items: [
          {
            course: config.courses[0],
            title: "Assignment 1",
            type: "Assignment",
            sourceId: "assignment1",
            assigned: "2027-01-05",
            date,
            time: "23:59",
          },
        ],
      },
    ]);
  let current = base();
  // Model the route's conditional persistence and reload the serialized snapshot.
  function commit(date: string) {
    const result = report(date);
    if (result.changed) current = JSON.parse(JSON.stringify(result.data));
    return result;
  }
  commit("2027-01-15");
  current.items[0].notes = "Keep my notes";
  current.items[0].done = 20;
  commit("2027-01-22");
  assert.equal(current.conflicts?.[0].incoming.date, "2027-01-22");
  const reversed = commit("2027-01-15");
  const { added, updated, held } = reversed.receipts[0];
  assert.deepEqual([added, updated, held], [0, 0, 0]);
  assert.equal(
    reversed.changed,
    true,
    "conflict-only changes must trigger a write",
  );
  assert.deepEqual(current.conflicts, []);
  assert.equal(current.items[0].notes, "Keep my notes");
  assert.equal(current.items[0].done, 20);
  assert.equal(commit("2027-01-15").changed, false);
});
