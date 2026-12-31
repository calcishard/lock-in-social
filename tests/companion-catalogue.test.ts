import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { empty, type Data } from "@/app/model";
import {
  addDiscoveredCourse,
  ingestCompanion,
  type Report,
} from "@/app/sync/companion";
import {
  stageCompanion,
  approveCompanion,
  reviewCourses,
} from "@/app/sync/companion-review";
import { findCourse } from "@/app/sync/imports";
import { valid } from "@/app/planner/validation";
import { isCourseCode, isZeroUnitCourse } from "../extension/course-code.js";
import {
  course,
  discoverPage,
  navigationTargets,
  parsePage,
  parseDate,
  termConfirmed,
} from "../extension/parser.js";

const codes = readFileSync(
  new URL("./fixtures/mcmaster-course-codes.txt", import.meta.url),
  "utf8",
)
  .trim()
  .split("\n")
  .filter((line) => !line.startsWith("#"))
  .flatMap((line) => {
    const [subject, numbers] = line.split(":");
    return numbers.split(",").map((number) => subject + " " + number);
  });
const cfg = {
  courses: [] as string[],
  discover: true,
  start: "2027-01-01",
  finish: "2027-04-30",
};
const base = (): Data => ({
  ...structuredClone(empty),
  autoCourses: true,
  school: "McMaster University",
  term: "Winter 2027",
  start: cfg.start,
  finish: cfg.finish,
  zone: "America/Toronto",
});
const cell = (text: string) => ({ text });
const origin = "https://avenue.cllmcmaster.ca";
const roster = (code: string) => ({
  status: "visible",
  pageKind: "roster",
  title: "Homepage - McMaster University",
  selectedTerm: "2027 Winter",
  headings: [],
  navigation: [
    {
      title:
        code +
        ": Course title, " +
        code.replace(" ", "_") +
        "_instructor_2271, 2027 Winter",
      href: origin + "/d2l/home/123",
      courseHome: true,
    },
  ],
});
const dates = (code: string) => ({
  status: "visible",
  pageKind: "dates",
  title: "Assignments - " + code,
  verifiedCourse: code,
  headings: [],
  cards: [],
  materials: [],
  tables: [
    {
      headers: ["Deliverable", "Due Date", "Due Time"],
      rows: [
        [cell("Final project"), cell("22 January 2027"), cell("11:59 PM")],
      ],
    },
  ],
});
const materials = (code: string) => ({
  status: "visible",
  pageKind: "content",
  title: "Content",
  verifiedCourse: code,
  headings: [],
  tables: [],
  cards: [],
  materials: [
    {
      title: "Assignment instructions",
      href: origin + "/d2l/le/content/123/viewContent/456/View",
    },
  ],
});
const mosaic = (code: string) => ({
  status: "visible",
  pageKind: "schedule",
  title: "Winter 2027 timetable",
  headings: [],
  grid: [
    {
      day: "Mon Jan 4, 2027",
      text: code + " Lecture C01 09:30 AM - 10:20 AM HH 709",
    },
  ],
  tables: [],
});

test("all 1,336 distinct public catalogue course codes survive roster, assignments, materials, Mosaic and server review", () => {
  assert.equal(new Set(codes).size, 1336);
  assert.equal(codes.length, 1336);
  assert.equal(
    codes.filter((c) => !/^[A-Z]{2,12} \d[A-Z][A-Z0-9]\d$/.test(c)).length,
    270,
  );
  for (const code of codes) {
    assert.ok(isCourseCode(code), code);
    const p = roster(code);
    assert.equal(course(p.navigation[0].title, cfg), code, code + " label");
    assert.deepEqual(
      discoverPage(p, cfg, "Avenue"),
      [code],
      code + " discovery",
    );
    assert.equal(
      navigationTargets(p, cfg, "Avenue").length,
      1,
      code + " navigation",
    );
    assert.deepEqual(
      discoverPage(
        {
          ...p,
          selectedTerm: "2026 Fall",
          navigation: [{ ...p.navigation[0], title: code + ", 2026 Fall" }],
        },
        cfg,
        "Avenue",
      ),
      [],
      code + " other term",
    );
    assert.deepEqual(
      discoverPage(p, { ...cfg, excludedCourses: [code] }, "Avenue"),
      [],
      code + " exclusion",
    );
    const work = parsePage(dates(code), cfg, "Avenue");
    assert.equal(work.length, 1, code + " due item");
    assert.equal(work[0].course, code);
    assert.equal(work[0].type, "Assignment");
    assert.equal(work[0].date, "2027-01-22");
    assert.equal(work[0].time, "23:59");
    const links = parsePage(materials(code), cfg, "Avenue");
    assert.equal(links.length, 1, code + " material");
    assert.equal(links[0].course, code);
    const classes = parsePage(mosaic(code), cfg, "Mosaic");
    assert.equal(classes.length, 1, code + " Mosaic class");
    assert.equal(classes[0].course, code);
    // Every course gets an isolated fake planner to preserve the real 16-course cap.
    const reports: Report[] = [
      {
        source: "Avenue",
        outcome: "partial",
        courses: [code],
        items: [...work, ...links] as Report["items"],
      },
      {
        source: "Mosaic",
        outcome: "partial",
        courses: [code],
        items: classes as Report["items"],
      },
      { source: "ChildsMath", outcome: "partial", courses: [], items: [] },
    ];
    const draft = stageCompanion(base(), reports);
    assert.deepEqual(reviewCourses(draft.data.companionDraft!), [code]);
    const result = approveCompanion(
      draft.data,
      draft.data.companionDraft!.id,
      [],
      [],
      undefined,
      isZeroUnitCourse(code) ? [code] : [],
    );
    assert.deepEqual(result.data.courses, [code], code + " persistence");
    assert.equal(result.data.items.length, 3, code + " persistence");
    assert.ok(valid(result.data), code + " validation");
    const second = ingestCompanion(result.data, reports);
    assert.equal(second.data.items.length, 3, code + " dedupe");
  }
});

test("new format families never collapse suffixes, invent rooms or override exclusions", () => {
  assert.equal(
    course("MATH 3ET3B", { ...cfg, courses: ["MATH 3ET3A"] }),
    "MATH 3ET3B",
  );
  assert.equal(course("CAS 707/738 W27", cfg), "");
  assert.equal(
    course("CAS 707/738 W27", { ...cfg, courses: ["CAS 738"] }),
    "CAS 738",
  );
  assert.equal(course("Hamilton Hall 707", cfg), "");
  assert.equal(course("Reading 707", cfg), "");
  assert.equal(
    course("CHEM 3EP3B Lecture C01 09:30 AM - 10:20 AM HH 707", cfg),
    "CHEM 3EP3B",
  );
  assert.equal(course("Room 707", cfg), "");
  assert.equal(course("Assignments - BUSADMIN C755", cfg), "BUSADMIN C755");
  assert.equal(findCourse("CHEM 3EP3B", ["CHEM 3EP3A"], 0), -1);
  assert.equal(termConfirmed("CHEM 3EP3B W27", cfg), true);
  assert.equal(termConfirmed("CHEM 3EP3B F26", cfg), false);
  assert.equal(
    termConfirmed("Spring 2027", {
      ...cfg,
      start: "2027-05-01",
      finish: "2027-08-31",
    }),
    true,
  );
  assert.equal(isZeroUnitCourse("MUSIC 1HB0B"), true);
  assert.equal(isZeroUnitCourse("CAS 700"), false);
  assert.deepEqual(
    addDiscoveredCourse(
      { ...base(), blockedCourses: ["CHEM 3EP3B"] },
      "CHEM 3EP3B",
    ).courses,
    [],
  );
});

test("course assessment formats distinguish final projects and named quizzes from tests", () => {
  const p = dates("CHEMENG 3L03");
  const rows = [
    [cell("Lab report 2"), cell("February 12, 2027"), cell("11:59 PM")],
    [cell("Group presentation"), cell("12 March 2027"), cell("10:30 AM")],
    [cell("Final project"), cell("Apr 7, 2027"), cell("11:59 PM")],
    [cell("Practice final exam"), cell("Apr 8, 2027"), cell("")],
    [cell("Final exam"), cell("Apr 22, 2027"), cell("07:00 PM")],
    [cell("Midterm reflection"), cell("Feb 10, 2027"), cell("")],
    [cell("Midterm 1"), cell("Feb 15, 2027"), cell("")],
    [cell("Tentative presentation"), cell("Feb 10, 2027"), cell("")],
  ];
  const items = parsePage(
    { ...p, tables: [{ ...p.tables[0], rows }] },
    cfg,
    "Avenue",
  );
  assert.deepEqual(
    items.map((i) => [i.title, i.type]),
    [
      ["Lab report 2", "Assignment"],
      ["Group presentation", "Assignment"],
      ["Final project", "Assignment"],
      ["Practice final exam", "Assignment"],
      ["Final exam", "Final"],
      ["Midterm reflection", "Assignment"],
      ["Midterm 1", "Midterm"],
    ],
  );
  const quiz = parsePage(
    {
      ...p,
      title: "Quizzes - CHEMENG 3L03",
      assessmentKind: "quiz",
      tables: [],
      datedLines: ["Chapter 4\nAvailable until 12 February 2027 11:59 PM"],
    },
    cfg,
    "Avenue",
  );
  // A closing date alone is not an assignment deadline.
  assert.equal(quiz.length, 0);
  assert.equal(
    parseDate("12 January 2027 or 13 January 2027", cfg, true),
    null,
  );
  assert.equal(parseDate("12 January", cfg, false), null);
  assert.ok(parsePage(materials("CHEMENG 3L03"), cfg, "Avenue").length);
  assert.equal(
    parsePage(
      { ...materials("CHEMENG 3L03"), title: "Content - COMPSCI 1DM3" },
      cfg,
      "Avenue",
    ).length,
    0,
  );
  assert.equal(
    parsePage(
      {
        ...materials("CHEMENG 3L03"),
        title: "Content - CHEMENG 3L03 Fall 2026",
      },
      cfg,
      "Avenue",
    ).length,
    0,
  );
});

test("Winter pre-semester import preserves the published section outlines with no released assignment records", () => {
  const a = roster("COMPSCI 1DM3");
  const shared = {
    title:
      "MATH 1AA3:All Sections of Math 1AA3 and 1ZB3 - MATH 1ZB3, 2027 Winter",
    href: origin + "/d2l/home/456",
    courseHome: true,
  };
  a.navigation.push(shared);
  assert.deepEqual(discoverPage(a, cfg, "Avenue"), [
    "COMPSCI 1DM3",
    "MATH 1ZB3",
  ]);
  const scoped = { ...cfg, excludedCourses: ["MATH 1ZB3"] };
  const courses = discoverPage(a, scoped, "Avenue");
  assert.deepEqual(courses, ["COMPSCI 1DM3"]);
  const page = {
    ...materials("COMPSCI 1DM3"),
    materials: [
      {
        title: "C01-C03-outline",
        href: origin + "/d2l/le/content/123/viewContent/456/View",
      },
      {
        title: "C02-C04-outline",
        href: origin + "/d2l/le/content/123/viewContent/457/View",
      },
    ],
  };
  const items = parsePage(page, scoped, "Avenue");
  assert.equal(items.length, 2);
  assert.ok(items.every((i) => i.type === "Syllabus"));
  assert.equal(
    parsePage({ ...dates("COMPSCI 1DM3"), tables: [] }, scoped, "Avenue")
      .length,
    0,
  );
  const reports: Report[] = [
    {
      source: "Avenue",
      outcome: "partial",
      courses,
      items: items as Report["items"],
    },
    { source: "Mosaic", outcome: "unavailable", courses: [], items: [] },
    { source: "ChildsMath", outcome: "unavailable", courses: [], items: [] },
  ];
  const draft = stageCompanion(
    { ...base(), blockedCourses: ["MATH 1ZB3"] },
    reports,
  );
  assert.deepEqual(reviewCourses(draft.data.companionDraft!), courses);
  const result = approveCompanion(
    draft.data,
    draft.data.companionDraft!.id,
    [],
    [],
  );
  assert.equal(result.data.items.length, 2);
  assert.ok(valid(result.data));
  assert.equal(ingestCompanion(result.data, reports).data.items.length, 2);
});
