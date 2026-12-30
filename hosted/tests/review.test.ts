import test from "node:test";
import assert from "node:assert/strict";
import { add } from "../app/dates";
import { newItem } from "../app/model";
import { forecast } from "../app/planner/pace";
import { semester } from "./semester";
import { plan, reviewStart, reviewDays } from "../app/planner/study-plan";

const today = "2026-12-30";
const quiz = { ...newItem("Test", 0, today), date: "2027-01-29", minutes: 180 };
test("automatic starts follow weight and date changes, including legacy defaults", () => {
  assert.equal(reviewStart({ ...quiz, prepMode: undefined }), "2027-01-22");
  assert.equal(reviewDays({ ...quiz, weight: "9.5" }), 7);
  assert.equal(reviewStart({ ...quiz, weight: "10" }), "2027-01-19");
  assert.equal(reviewDays({ ...quiz, weight: "19.9" }), 10);
  assert.equal(reviewStart({ ...quiz, weight: "20" }), "2027-01-15");
  for (const type of ["Midterm", "Final"]) {
    assert.equal(
      reviewStart({ ...quiz, type, weight: "5", date: "2027-02-22" }),
      "2027-02-08",
    );
  }
  assert.equal(
    reviewStart({ ...quiz, date: "2027-03-18", prep: "2027-01-22" }),
    "2027-03-11",
  );
  assert.equal(reviewStart({ ...quiz, date: "" }), "");
});
test("explicit and legacy custom starts stay fixed", () => {
  const manual = { ...quiz, prep: "2027-01-10", weight: "25" };
  assert.equal(reviewStart({ ...manual, prepMode: undefined }), manual.prep);
  assert.equal(
    reviewStart({ ...manual, prepMode: "custom", date: "2027-02-02" }),
    manual.prep,
  );
});
test("review stays inside the window and redistributes only remaining minutes", () => {
  const s = plan(quiz, today);
  assert.equal(s.portion("2027-01-21"), 0);
  assert.equal(s.portion("2027-01-22"), 26);
  assert.equal(s.portion(quiz.date), 0);
  const day = "2027-01-24";
  const progress = plan({ ...quiz, done: 60, history: { [day]: 40 } }, day);
  assert.equal(progress.portion(day), 0);
  assert.equal(
    Array.from({ length: 7 }, (_, n) => progress.portion(add(day, n))).reduce(
      (a, b) => a + b,
      0,
    ),
    120,
  );
  assert.equal(plan({ ...quiz, status: "Completed" }, day).portion(day), 0);
  assert.equal(plan(quiz, quiz.date).portion(quiz.date), 0);
  assert.equal(plan(quiz, "2027-01-28").portion("2027-01-28"), 180);
});
test("workload forecast matches the daily review window", () => {
  const data = semester();
  data.items = [quiz];
  const active = forecast(data, "2027-01-04").dates.filter(
    (d) => d.parts.length,
  );
  assert.equal(active[0].date, "2027-01-22");
  assert.equal(active.length, 7);
  assert.equal(forecast(data, quiz.date).dates[0].parts.length, 0);
});
