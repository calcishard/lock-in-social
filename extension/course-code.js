// McMaster catalogue formats: 1DM3, 3EP3B, 707, 743A, T734A.
// Keep this grammar shared with the server. A code format alone is not
// evidence of enrolment; portal/term checks must still establish that.
export const subjectPattern = "[A-Z]{2,12}";
export const standardNumberPattern = "\\d[A-Z][A-Z0-9]\\d[A-Z]?";
export const graduateNumberPattern = "[A-Z]?[6-9]\\d{2}[A-Z]?";
export const courseNumberPattern =
  "(?:" + standardNumberPattern + "|" + graduateNumberPattern + ")";
const fullCode = new RegExp(
  "^" + subjectPattern + " " + courseNumberPattern + "$",
);
export const isCourseCode = (code) =>
  typeof code === "string" && fullCode.test(code);

const normalized = (s) =>
  String(s || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
const metadata =
  /^(?:ROOM|HALL|CHAPTER|PAGE|QUESTION|LECTURE|LAB|LABORATORY|TUTORIAL|ASSIGNMENT|QUIZ|TEST|EXAM|SECTION|UNIT|WEEK|TOPIC|MODULE|BUILDING|READING|REPORT|PROJECT|DELIVERABLE|PRESENTATION|ISBN|OFFICE|CLASS|COURSE|VIEW|WINTER|FALL|SPRING|SUMMER)$/;
const pair = (subject, number) => subject + " " + number;
// A numeric code looks like a room or chapter number. Discover it only from
// an explicit leading course label, never from the middle of arbitrary text.
export function courseCandidates(text) {
  const raw = String(text || "").toUpperCase();
  const expanded = raw.replace(
    new RegExp(
      "\\b(" +
        subjectPattern +
        ")\\s+(" +
        courseNumberPattern +
        ")\\s*(?:/|\\bAND\\b)\\s*(" +
        courseNumberPattern +
        ")\\b",
      "g",
    ),
    "$1 $2 $1 $3",
  );
  const s = normalized(expanded);
  const results = new Set();
  for (const m of s.matchAll(
    new RegExp(
      "\\b(" + subjectPattern + ") ?(" + standardNumberPattern + ")\\b",
      "g",
    ),
  )) {
    if (!metadata.test(m[1])) results.add(pair(m[1], m[2]));
  }
  // Strip only recognized catalogue/LMS title prefixes, never arbitrary
  // words, so "Hamilton Hall 707" cannot invent a graduate course.
  const leading = normalized(
    raw.replace(
      /^(?:(?:HOMEPAGE|ASSIGNMENTS|QUIZZES|CONTENT|COURSE HOME|VIEW)\s*[-:–—]\s*|VIEW\s+|(?:WINTER|FALL|SPRING(?:\/SUMMER)?|SUMMER)\s+20\d{2}\s*[•:–—-]\s*)/i,
      "",
    ),
  );
  const numeric = leading.match(
    new RegExp(
      "^(" + subjectPattern + ") ?(" + graduateNumberPattern + ")(?= |$)",
    ),
  );
  if (numeric && !metadata.test(numeric[1])) {
    results.add(pair(numeric[1], numeric[2]));
    // Explicit compact cross-list: CAS 707/738. Do not mistake a room
    // further down the label for a second subject.
    const shared = raw.match(
      new RegExp(
        "\\b(" +
          subjectPattern +
          ")\\s+(" +
          graduateNumberPattern +
          ")\\s*(?:/|\\bAND\\b)\\s*(" +
          courseNumberPattern +
          ")\\b",
      ),
    );
    if (shared && shared[1] === numeric[1] && shared[2] === numeric[2])
      results.add(pair(shared[1], shared[3]));
  }
  return [...results];
}

export function isZeroUnitCourse(code) {
  return new RegExp("^" + subjectPattern + " \\d[A-Z][A-Z0-9]0[A-Z]?$").test(
    code,
  );
}
