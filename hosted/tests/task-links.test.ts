import assert from "node:assert/strict";
import test from "node:test";
import { taskLinks, avenueCourseHome } from "../app/planner/task-links";
const quiz = { c: 0, title: "Quiz 1", source: "Avenue", url: "" };
const course = "CS 101";
const exact =
  "https://avenue.cllmcmaster.ca/d2l/lms/quizzing/user/quiz_summary.d2l?qi=12&ou=88";
const outline =
  "https://avenue.cllmcmaster.ca/content/enforced/88-CS101/outline.pdf";

test("prefer a direct item URL over course and portal fallbacks", () => {
  const resolve = taskLinks([{ ...quiz, url: outline }], [course], {
    Avenue: "https://avenue.mcmaster.ca/",
  });
  assert.equal(resolve({ ...quiz, url: exact })?.href, exact);
  assert.equal(
    resolve({ ...quiz, url: exact })?.label,
    "Open Quiz 1 on Avenue",
  );
  assert.equal(
    resolve(quiz)?.href,
    "https://avenue.cllmcmaster.ca/d2l/home/88",
  );
  assert.match(resolve(quiz)?.label || "", /course page/);
});

test("fallback links remain honest and course specific", () => {
  const resolve = taskLinks(
    [{ ...quiz, url: outline, c: 1 }],
    [course, "CS 102"],
    {},
  );
  assert.equal(resolve(quiz)?.href, "https://avenue.mcmaster.ca/");
  assert.match(resolve(quiz)?.label || "", /direct item link unavailable/);
  assert.equal(
    resolve({ ...quiz, source: "", url: "javascript:alert(1)" }),
    undefined,
  );
  assert.equal(
    avenueCourseHome(
      "https://example.org/content/enforced/88-CS101/outline.pdf",
    ),
    undefined,
  );
  assert.equal(
    taskLinks([], [course], {
      "CS 101 Avenue": "https://avenue.cllmcmaster.ca/d2l/home/99",
    })(quiz)?.href,
    "https://avenue.cllmcmaster.ca/d2l/home/99",
  );
});
