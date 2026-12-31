import { milestones } from "@/app/social/achievements";
import assert from "node:assert/strict";
import test from "node:test";
import { add, localTime, todayISO, weekStart } from "@/app/dates";
import { key, newItem, validTermDate } from "@/app/model";
import { validReading, inRange } from "@/app/planner/attendance";
import { inClass } from "@/app/planner/location";
import { forecast } from "@/app/planner/pace";
import { indexPlanner, progressFor } from "@/app/planner/selectors";
import { slots } from "@/app/planner/study-plan";
import { valid } from "@/app/planner/validation";
import { semester, monday } from "./semester";

const lecture = {
  ...newItem("Class", 0, monday),
  title: "Lecture",
  time: "09:00",
  end: "10:00",
};
test("Toronto dates stay on the local day through midnight and daylight saving", () => {
  const data = semester();
  assert.equal(todayISO(data.zone, new Date("2027-01-05T02:00Z")), monday);
  assert.equal(localTime(data.zone, new Date("2027-03-14T07:00Z")), "03:00");
  assert.equal(weekStart("2027-03-14"), "2027-03-08");
  assert.equal(validTermDate("2027-02-29", data), false);
  assert.equal(valid(data), true);
  assert.equal(valid({ ...data, courses: ["CS 101", "cs 101"] }), false);
});
test("automatic blocks clear class by ten minutes and respect day overrides", () => {
  const data = semester();
  data.items = [lecture];
  assert.deepEqual(slots(data, monday), ["10:10", "11:20"]);
  data.daily = { [monday]: ["15:00", "18:00"] };
  assert.deepEqual(slots(data, monday), data.daily[monday]);
});
test("check-in requires the right day, a running class and a recent, accurate fix", () => {
  assert.ok(inClass(lecture, monday, "09:00"));
  assert.ok(!inClass(lecture, monday, "10:00"));
  assert.ok(!inClass(lecture, add(monday, 1), "09:05"));
  const fix = { lat: 0, lon: 0, accuracy: 12, at: 1000 };
  assert.ok(validReading(fix, 2000));
  assert.ok(!validReading(fix, 62000));
  assert.ok(!validReading({ ...fix, accuracy: 100 }, 2000));
  assert.ok(inRange(fix, fix));
  assert.ok(!inRange(fix, { lat: 0.01, lon: 0 }));
});
test("progress combines course totals inside the range and completed work leaves Upcoming", () => {
  const data = semester();
  const work = {
    ...newItem("Assignment", 1, monday),
    title: "Essay",
    date: add(monday, 2),
    status: "Completed",
  };
  data.items = [
    lecture,
    work,
    { ...lecture, time: "08:00", status: "Attended" },
  ];
  data.logs[key(monday, 1)] = { mins: 50, reviewed: true, notes: "" };
  data.logs[key(add(monday, 1), 0)] = { mins: 30, reviewed: false, notes: "" };
  const { byCourse, total } = progressFor(data, monday, monday);
  assert.deepEqual(total, {
    att: 1,
    classes: 2,
    done: 1,
    total: 1,
    started: 1,
    minutes: 50,
    logs: 1,
    reviewed: 1,
  });
  assert.equal(byCourse[0].minutes, 0);
  const index = indexPlanner(data.items);
  assert.equal(index.classes.get(monday)?.[0].time, "08:00");
  assert.equal(index.upcoming.length, 0);
});
test("forecast uses remaining minutes, respects release and reports same-day overflow", () => {
  const data = semester();
  const due = add(monday, 1);
  data.items = [
    { ...newItem("Assignment", 0, due), date: due, minutes: 90, done: 10 },
  ];
  data.budget = 60;
  const { dates } = forecast(data, monday);
  assert.equal(dates[0].parts.length, 0);
  assert.equal(dates[1].parts[0].minutes, 60);
  assert.equal(dates[1].overflow, 20);
});

test("medal dates persist and the weekly score caps each day", () => {
  const data = semester();
  data.logs[key(monday, 0)] = { mins: 300, notes: "", reviewed: false };
  const first = milestones(data, monday);
  assert.equal(first.weekly, 240);
  assert.equal(first.awards.spark, monday);
  data.earned = first.awards;
  assert.equal(milestones(data, add(monday, 1)).awards.spark, monday);
});
