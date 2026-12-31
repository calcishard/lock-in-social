import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { empty, type Data } from "@/app/model";
import { normalize, parseCalendar } from "@/app/sync/imports";
import { forecast } from "@/app/planner/pace";
import { collectVisible } from "../extension/collector.js";
import { parsePage } from "../extension/parser.js";
import { validPortalQuery } from "../extension/portal-link.js";

const fixture = (name: string) =>
  readFileSync(
    new URL("./fixtures/change-set-3/" + name, import.meta.url),
    "utf8",
  );
const data: Data = {
  ...structuredClone(empty),
  courses: ["COMPSCI 1DM3", "MATH 1ZB3"],
  start: "2027-01-04",
  finish: "2027-04-22",
  zone: "America/Toronto",
};
const cfg = {
  courses: data.courses,
  start: data.start,
  finish: data.finish,
  discover: true,
};
function dom(name: string, url: string) {
  const d = new JSDOM(fixture(name), { url });
  const win = d.window;
  Object.defineProperty(win.HTMLElement.prototype, "innerText", {
    get() {
      return this.textContent;
    },
  });
  win.Element.prototype.getClientRects = function () {
    return (this.closest("[hidden]") ? [] : [{}]) as unknown as DOMRectList;
  };
  for (const [k, v] of Object.entries({
    document: win.document,
    location: win.location,
    getComputedStyle: win.getComputedStyle.bind(win),
  }))
    Object.defineProperty(globalThis, k, { configurable: true, value: v });
  return {
    doc: win.document,
    close() {
      win.close();
      for (const k of ["document", "location", "getComputedStyle"])
        Reflect.deleteProperty(globalThis, k);
    },
  };
}
test("08 unknown release is blank and does not consume study budget; date-only test has no clock", () => {
  const item = normalize(
    {
      course: data.courses[0],
      type: "Assignment",
      title: "Unreleased",
      date: "2027-02-15",
      source: "Avenue",
    },
    data,
  );
  assert.equal(item.assigned, "");
  assert.equal(
    forecast({ ...data, items: [item] }, "2027-02-01").dates.flatMap(
      (d) => d.parts,
    ).length,
    0,
  );
  const exam = normalize(
    {
      course: data.courses[0],
      type: "Test",
      title: "Date only",
      date: "2027-02-12",
      source: "Avenue",
    },
    data,
  );
  assert.equal(exam.time, "");
});
test("09 recurrence exceptions keep original identity, suppress cancellations, and honor DST", async () => {
  const rows = await parseCalendar(fixture("calendar.ics"), "Mosaic", -2, data);
  const a = rows.filter((i) => i.group === "section-a");
  assert.deepEqual(
    a.map((i) => [i.date, i.time, i.room]),
    [
      ["2027-03-05", "09:30", "Room A"],
      ["2027-03-20", "10:30", "Room B"],
      ["2027-04-02", "09:30", "Room A"],
    ],
  );
  assert.deepEqual(
    rows.filter((i) => i.group === "section-b").map((i) => i.time),
    ["09:30", "09:30", "10:30"],
  );
  const before = await parseCalendar(
    fixture("calendar.ics").replace(
      /BEGIN:VEVENT\r?\nUID:section-a\r?\nRECURRENCE-ID[^]*?END:VEVENT\r?\n/g,
      "",
    ),
    "Mosaic",
    -2,
    data,
  );
  assert.equal(
    a[1].external,
    before.find((i) => i.group === "section-a" && i.date === "2027-03-19")
      ?.external,
  );
});
test("13 delayed TOC panel and Load More return all 107 topics, not 14 or 95", async () => {
  const { doc, close } = dom(
    "avenue.html",
    "https://avenue.cllmcmaster.ca/d2l/le/content/123/Home",
  );
  try {
    const panel = doc.getElementById("panel")!;
    doc.getElementById("toc")!.addEventListener("click", () => {
      doc.getElementById("lectures")!.setAttribute("aria-selected", "false");
      doc.getElementById("toc")!.setAttribute("aria-selected", "true");
      setTimeout(() => {
        panel.setAttribute("aria-labelledby", "toc");
        panel.innerHTML = doc.getElementById("toc-fixture")!.innerHTML;
        doc.getElementById("more")!.addEventListener("click", () =>
          setTimeout(() => {
            doc.getElementById("more")?.remove();
            for (let i = 96; i <= 107; i++)
              panel.insertAdjacentHTML(
                "beforeend",
                '<a href="/d2l/le/content/123/viewContent/' +
                  i +
                  '/View">Topic ' +
                  i +
                  "</a>",
              );
          }, 80),
        );
      }, 80);
    });
    const page = await collectVisible("Avenue", true, data.start);
    assert.equal(page.materials?.length, 107);
  } finally {
    close();
  }
});
test("14 ChildsMath recognizes only safe sample resource links, 9 due and 2 date-only tests", async () => {
  const { close } = dom(
    "childsmath.html",
    "https://www.childsmath.ca/childsa/forms/1zStuff/announce.php?comp=dates",
  );
  try {
    const page = await collectVisible("ChildsMath");
    const rows = parsePage(page, cfg, "ChildsMath");
    assert.equal(rows.filter((i) => i.type === "Assignment").length, 9);
    assert.deepEqual(
      rows.filter((i) => i.type === "Test").map((i) => i.time),
      ["", ""],
    );
    assert.equal(rows.filter((i) => i.type === "Material").length, 2);
    assert.equal(
      parsePage(page, { ...cfg, courses: [] }, "ChildsMath").length,
      0,
    );
    const base = "https://www.childsmath.ca/childsa/forms/1zStuff/announce.php";
    assert.equal(
      validPortalQuery(
        new URL(base + "?get_group_content=4&group_number=2"),
        "ChildsMath",
      ),
      true,
    );
    assert.equal(
      validPortalQuery(new URL(base + "?get_content=23"), "ChildsMath"),
      true,
    );
    assert.equal(
      validPortalQuery(new URL(base + "?get_content=23&token=x"), "ChildsMath"),
      false,
    );
  } finally {
    close();
  }
});

test("08 actual availability observation and manual release stay distinct from deadline", async () => {
  const { merge } = await import("@/app/sync/merge");
  const { releaseDay } = await import("@/app/planner/release");
  const { progressFor } = await import("@/app/planner/selectors");
  const raw = {
    course: data.courses[0],
    type: "Assignment",
    title: "Assignment 3",
    source: "ChildsMath",
    sourceId: "assignment3",
    date: "2027-02-15",
  };
  const unknown = normalize(raw, data);
  assert.equal(releaseDay(unknown), "");
  assert.equal(
    progressFor({ ...data, items: [unknown] }, data.start, data.finish).total
      .total,
    0,
  );
  const observed = normalize({ ...raw, available: true }, data);
  assert.equal(observed.assigned, "");
  assert.ok(observed.availableSince);
  const saved = {
    ...unknown,
    assigned: "2027-01-12",
    releaseOrigin: "manual" as const,
    notes: "my notes",
  };
  const result = merge({ ...data, items: [saved] }, [observed]).data.items[0];
  assert.equal(result.assigned, "2027-01-12");
  assert.equal(result.notes, "my notes");
  assert.equal(result.availableSince, observed.availableSince);
  assert.equal(
    parsePage(
      {
        status: "visible",
        pageKind: "dates",
        title: "COMPSCI 1DM3 Winter 2027",
        datedLines: ["Assignment 4\nAvailable until 2027-02-15 23:59"],
      },
      cfg,
      "Avenue",
    ).length,
    0,
  );
  const { parseDate } = await import("../extension/parser.js");
  assert.equal(parseDate("2027-02-12 25:99", cfg, true), null);
});

test("09 explicit cancellations preserve attendance and do not delete absent records; 451+ events import", async () => {
  const { parseCalendarResult, reconcileCalendar } = await import(
    "@/app/sync/imports"
  );
  const raw = fixture("calendar.ics");
  const original = await parseCalendar(
    raw
      .replace(/EXDATE[^\r\n]*\r?\n/g, "")
      .replace(
        /BEGIN:VEVENT\r?\nUID:section-a\r?\nRECURRENCE-ID[^]*?END:VEVENT\r?\n/g,
        "",
      ),
    "Mosaic",
    -2,
    data,
  );
  const stored = original.map((i) => ({
    ...i,
    imported: true,
    status: i.date === "2027-03-12" ? "Attended" : i.status,
  }));
  const res = await parseCalendarResult(raw, "Mosaic", -2, data);
  const merged = reconcileCalendar(
    { ...data, items: stored },
    res,
    "Mosaic",
    "2027-03-01",
  );
  assert.equal(merged.cancelled, 1);
  assert.ok(
    merged.data.items.some(
      (i) => i.date === "2027-03-12" && i.status === "Attended",
    ),
  );
  assert.ok(
    !merged.data.items.some(
      (i) => i.group === "section-a" && i.date === "2027-03-26",
    ),
  );
  assert.equal(merged.data.conflicts?.length, 1);
  assert.equal(
    merged.data.items.filter(
      (i) =>
        i.group === "section-a" && i.calendarOccurrence === "2027-03-19T09:30",
    ).length,
    1,
  );
  const big =
    "BEGIN:VCALENDAR\nVERSION:2.0\n" +
    Array.from(
      { length: 451 },
      (_, i) =>
        "BEGIN:VEVENT\nUID:fixture-" +
        i +
        "\nDTSTART:20270115T093000\nDTEND:20270115T102000\nSUMMARY:COMPSCI 1DM3 Lecture\nEND:VEVENT\n",
    ).join("") +
    "END:VCALENDAR";
  assert.equal((await parseCalendar(big, "Mosaic", -2, data)).length, 451);
});

test("14 collapsed sample group is expanded only on a temporary tab; leaves are never navigation targets", async () => {
  const { doc, close } = dom(
    "childsmath.html",
    "https://www.childsmath.ca/childsa/forms/1zStuff/announce.php?comp=dates",
  );
  try {
    doc
      .querySelector("aside")!
      .insertAdjacentHTML(
        "beforeend",
        '<button aria-expanded="false" aria-controls="samples">Sample Tests</button><div id="samples" hidden><a href="?get_group_content=7&amp;group_number=1">Test 1</a><a href="?get_group_content=7&amp;group_number=2">Test 2</a><a href="?get_content=42">Sample exam</a><a href="?get_content=43&amp;token=x">Sample test 4</a><a href="../attempt.php?id=1">Test 3</a></div>',
      );
    const control = doc.querySelector("button")!;
    let clicks = 0;
    control.onclick = () => {
      clicks++;
      control.setAttribute("aria-expanded", "true");
      doc.getElementById("samples")!.hidden = false;
    };
    const open = await collectVisible("ChildsMath", false);
    assert.equal(clicks, 0);
    assert.equal(open.materials?.length, 2);
    const fresh = await collectVisible("ChildsMath", true);
    assert.equal(clicks, 1);
    assert.equal(fresh.materials?.length, 5);
    assert.ok(
      fresh.navigation?.every(
        (x) =>
          !x.href.includes("get_content") &&
          !x.href.includes("get_group_content") &&
          !x.href.includes("attempt"),
      ),
    );
    assert.equal(
      parsePage(
        fresh,
        { ...cfg, courses: ["MATH 1AA3", "MATH 1ZB3"] },
        "ChildsMath",
      ).length,
      0,
    );
  } finally {
    close();
  }
});

test("13 a temporarily disabled Load More is not a terminal page", async () => {
  const { doc, close } = dom(
    "avenue.html",
    "https://avenue.cllmcmaster.ca/d2l/le/content/123/Home",
  );
  try {
    const panel = doc.getElementById("panel")!;
    doc.getElementById("lectures")!.setAttribute("aria-selected", "false");
    doc.getElementById("toc")!.setAttribute("aria-selected", "true");
    panel.setAttribute("aria-labelledby", "toc");
    panel.innerHTML = doc.getElementById("toc-fixture")!.innerHTML;
    const more = doc.getElementById("more") as HTMLButtonElement;
    more.disabled = true;
    more.onclick = () => {
      more.remove();
      for (let i = 96; i <= 107; i++)
        panel.insertAdjacentHTML(
          "beforeend",
          '<a href="/d2l/le/content/123/viewContent/' +
            i +
            '/View">Topic ' +
            i +
            "</a>",
        );
    };
    setTimeout(() => {
      more.disabled = false;
    }, 650);
    const page = await collectVisible("Avenue", true, data.start);
    assert.equal(page.materials?.length, 107);
    assert.deepEqual(page.coverageReasons, []);
  } finally {
    close();
  }
});

test("13 a permanently disabled Load More reports incomplete coverage", async () => {
  const { doc, close } = dom(
    "avenue.html",
    "https://avenue.cllmcmaster.ca/d2l/le/content/123/Home",
  );
  try {
    const panel = doc.getElementById("panel")!;
    doc.getElementById("lectures")!.setAttribute("aria-selected", "false");
    doc.getElementById("toc")!.setAttribute("aria-selected", "true");
    panel.setAttribute("aria-labelledby", "toc");
    panel.innerHTML = doc.getElementById("toc-fixture")!.innerHTML;
    (doc.getElementById("more") as HTMLButtonElement).disabled = true;
    const page = await collectVisible("Avenue", true, data.start);
    assert.equal(page.materials?.length, 95);
    assert.ok(
      page.coverageReasons?.some((r) => /pagination|content index/i.test(r)),
    );
  } finally {
    close();
  }
});

test("14 expanded Sample Tests with empty or hidden resources reports incomplete coverage", async () => {
  const { doc, close } = dom(
    "childsmath.html",
    "https://www.childsmath.ca/childsa/forms/1zStuff/announce.php?comp=dates",
  );
  try {
    doc
      .querySelector("aside")!
      .insertAdjacentHTML(
        "beforeend",
        '<button aria-expanded="false" aria-controls="samples">Sample Tests</button><div id="samples"><a hidden href="?get_content=42">Sample exam</a></div>',
      );
    const control = doc.querySelector("button")!;
    control.onclick = () => control.setAttribute("aria-expanded", "true");
    const failed = await collectVisible("ChildsMath", true);
    assert.ok(failed.coverageReasons?.some((r) => /sample group/.test(r)));
    assert.ok(
      !failed.materials?.some((m) => m.href.includes("get_content=42")),
    );
    setTimeout(() => {
      doc.querySelector("#samples a")!.removeAttribute("hidden");
    }, 180);
    const recovered = await collectVisible("ChildsMath", true);
    assert.ok(
      recovered.materials?.some((m) => m.href.includes("get_content=42")),
    );
    assert.ok(!recovered.coverageReasons?.some((r) => /sample group/.test(r)));
  } finally {
    close();
  }
});

test("14 controlled lecture notes group verifies actual safe resource links, not expansion alone", async () => {
  const { doc, close } = dom(
    "childsmath.html",
    "https://www.childsmath.ca/childsa/forms/1zStuff/announce.php?comp=dates",
  );
  try {
    doc
      .querySelector("aside")!
      .insertAdjacentHTML(
        "beforeend",
        '<button aria-expanded="false" aria-controls="notes">Lecture Notes</button><div id="notes" hidden></div>',
      );
    const control = doc.querySelector("button")!;
    control.onclick = () => {
      control.setAttribute("aria-expanded", "true");
      doc.getElementById("notes")!.hidden = false;
      setTimeout(() => {
        doc.getElementById("notes")!.innerHTML =
          '<a href="?get_content=85">Week 1 notes</a><a href="../attempt.php?id=2">Start attempt</a>';
      }, 180);
    };
    const fresh = await collectVisible("ChildsMath", true);
    assert.ok(fresh.materials?.some((m) => m.title === "Week 1 notes"));
    assert.ok(!fresh.coverageReasons?.some((r) => /group resources/.test(r)));
    assert.ok(!fresh.materials?.some((m) => m.href.includes("attempt")));
    assert.ok(fresh.navigation?.every((n) => !n.href.includes("get_content")));
  } finally {
    close();
  }
});

test("13 a Load More label changing to Loading cannot signal completion", async () => {
  const { doc, close } = dom(
    "avenue.html",
    "https://avenue.cllmcmaster.ca/d2l/le/content/123/Home",
  );
  try {
    const panel = doc.getElementById("panel")!;
    doc.getElementById("lectures")!.setAttribute("aria-selected", "false");
    doc.getElementById("toc")!.setAttribute("aria-selected", "true");
    panel.setAttribute("aria-labelledby", "toc");
    panel.innerHTML = doc.getElementById("toc-fixture")!.innerHTML;
    const more = doc.getElementById("more") as HTMLButtonElement;
    more.disabled = true;
    more.textContent = "Loading…";
    more.onclick = () => {
      more.remove();
      for (let i = 96; i <= 107; i++)
        panel.insertAdjacentHTML(
          "beforeend",
          `<a href="/d2l/le/content/123/viewContent/${i}/View">Topic ${i}</a>`,
        );
    };
    setTimeout(() => {
      more.disabled = false;
      more.textContent = "Load More";
    }, 1400);
    const page = await collectVisible("Avenue", true, data.start);
    assert.equal(page.materials?.length, 107);
    assert.deepEqual(page.coverageReasons, []);
  } finally {
    close();
  }
});

test("08 collector preserves literal closing date and separate closing time through parsing", async () => {
  const { doc, close } = dom(
    "avenue.html",
    "https://avenue.cllmcmaster.ca/d2l/lms/dropbox/user/folders_list.d2l?ou=123",
  );
  try {
    doc.title = "Assignments - COMPSCI 1DM3 Winter 2027";
    doc.body.innerHTML = `<table>
      <tr><th>Assignment</th><th>Due date</th><th>Closing date</th><th>Closing time</th></tr>
      <tr><td>Assignment 1</td><td>January 15, 2027</td><td>January 17, 2027</td><td>10:00 AM</td></tr>
    </table><table>
      <tr><th>Assignment</th><th>Closing date</th></tr>
      <tr><td>Assignment 2</td><td>January 18, 2027</td></tr>
    </table>`;
    const page = await collectVisible("Avenue");
    assert.equal(page.tables?.length, 2);
    const rows = parsePage(page, cfg, "Avenue");
    assert.equal(rows.length, 1); // Closing-only is not a due date.
    assert.equal(rows[0].date, "2027-01-15");
    assert.equal(rows[0].closingDate, "2027-01-17");
    assert.equal(rows[0].closingTime, "10:00");
  } finally {
    close();
  }
});

function selectFixtureContents(doc: Document) {
  const panel = doc.getElementById("panel")!;
  doc.getElementById("lectures")!.setAttribute("aria-selected", "false");
  doc.getElementById("toc")!.setAttribute("aria-selected", "true");
  panel.setAttribute("aria-labelledby", "toc");
  panel.innerHTML = doc.getElementById("toc-fixture")!.innerHTML;
  return panel;
}

function appendTopics(panel: HTMLElement, first: number, last: number) {
  for (let i = first; i <= last; i++)
    panel.insertAdjacentHTML(
      "beforeend",
      `<a href="/d2l/le/content/123/viewContent/${i}/View">Topic ${i}</a>`,
    );
}

test("13 accessible loading status without visible text cannot signal completion", async () => {
  const { doc, close } = dom(
    "avenue.html",
    "https://avenue.cllmcmaster.ca/d2l/le/content/123/Home",
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const panel = selectFixtureContents(doc);
    doc.getElementById("more")!.outerHTML =
      '<span id="spinner" role="status" aria-label="Loading…"></span>';
    timer = setTimeout(() => {
      doc.getElementById("spinner")!.remove();
      appendTopics(panel, 96, 107);
    }, 2500);
    const page = await collectVisible("Avenue", true, data.start);
    assert.equal(page.materials?.length, 107);
    assert.deepEqual(page.coverageReasons, []);
  } finally {
    clearTimeout(timer);
    close();
  }
});

test("13 delayed content replacement cannot signal completion after an intermediate chunk", async () => {
  const { doc, close } = dom(
    "avenue.html",
    "https://avenue.cllmcmaster.ca/d2l/le/content/123/Home",
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const panel = selectFixtureContents(doc);
    const more = doc.getElementById("more")!;
    more.onclick = () => {
      more.remove();
      appendTopics(panel, 96, 100);
      // A renderer can briefly have no pagination control or busy marker.
      timer = setTimeout(() => appendTopics(panel, 101, 107), 3500);
    };
    const page = await collectVisible("Avenue", true, data.start);
    assert.equal(page.materials?.length, 107);
    assert.deepEqual(page.coverageReasons, []);
  } finally {
    clearTimeout(timer);
    close();
  }
});

test("13 a persistent spinner without a control reports incomplete coverage", async () => {
  const { doc, close } = dom(
    "avenue.html",
    "https://avenue.cllmcmaster.ca/d2l/le/content/123/Home",
  );
  try {
    const panel = selectFixtureContents(doc);
    doc.getElementById("more")!.remove();
    panel.insertAdjacentHTML(
      "beforeend",
      '<span class="d2l-spinner" title="Loading…"></span>',
    );
    const page = await collectVisible("Avenue", true, data.start);
    assert.equal(page.materials?.length, 95);
    assert.ok(
      page.coverageReasons?.some((r) => /content index|pagination/i.test(r)),
    );
  } finally {
    close();
  }
});
