import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { original } from "@/app/profile/appearance";
import { Navigation, type Page } from "@/app/shell/navigation";
import { semester, monday } from "./semester";
function render(page: Page) {
  const noop = () => {};
  return renderToStaticMarkup(
    createElement(
      Navigation,
      {
        page,
        go: noop,
        profile: original,
        menu: false,
        setMenu: noop,
        pendingFriends: 0,
        pendingGroups: 0,
        settings: noop,
        create: noop,
        handle: "student",
        data: semester(),
        today: monday,
        selectedWeek: "2027-01-11",
      },
      null,
    ),
  );
}
test("timetable heading follows the selected week independently of today", () => {
  assert.match(render("timetable"), /Week of Jan 11, 2027/);
});
test("course zero has a heading and the active social tab is marked", () => {
  assert.match(render(0), /<h1>.*CS 101<\/h1>/);
  assert.match(render("rooms"), /aria-current="page">Study rooms<\/button>/);
});
