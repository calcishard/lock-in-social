import { parse, type DefaultTreeAdapterMap } from "parse5";
import { days } from "@/app/dates";
import type { AcademicTerm, DateRange } from "./model";

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];
const isElement = (node: Node): node is Element => "tagName" in node;
const children = (node: Node): Node[] =>
  "childNodes" in node ? node.childNodes : [];
function elements(node: Node, tag: string): Element[] {
  return children(node).flatMap((child) => [
    ...(isElement(child) && child.tagName === tag ? [child] : []),
    ...elements(child, tag),
  ]);
}
const tidy = (value: string) => value.replace(/\s+/g, " ").trim();
function content(node: Node): string {
  return "#text" === node.nodeName && "value" in node
    ? node.value
    : children(node).map(content).join(" ");
}
const cellText = (node: Node) => tidy(content(node));
const hasClass = (node: Node, name: string) =>
  isElement(node) &&
  !!node.attrs
    .find((a) => a.name === "class")
    ?.value.split(/\s+/)
    .includes(name);
const months =
  "January February March April May June July August September October November December".split(
    " ",
  );
const monthPattern = months.join("|");
const datePattern = new RegExp(
  "\\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\\s+(" +
    monthPattern +
    ")\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,\\s*(20\\d{2}))?",
  "gi",
);

function range(text: string, year: number, allowNote = false): DateRange {
  // The Registrar appends a clinical-placement caveat to the winter start.
  const clean = allowNote ? text.split(/\*?\s*Note:/i)[0] : text;
  const matches = [...clean.matchAll(datePattern)];
  if (!matches.length || matches.length > 2)
    throw Error("Unrecognized Registrar date: " + text.slice(0, 100));
  const dates = matches.map((match) => {
    const month =
      months.findIndex((m) => m.toLowerCase() === match[1].toLowerCase()) + 1;
    const date = `${year}-${String(month).padStart(2, "0")}-${match[2].padStart(2, "0")}`;
    if (
      (match[3] && +match[3] !== year) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      throw Error("Invalid Registrar date");
    const weekday = new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      timeZone: "UTC",
    }).format(new Date(date));
    if (!match[0].toLowerCase().startsWith(weekday.toLowerCase()))
      throw Error("Registrar weekday mismatch");
    return date;
  });
  const [start, end = start] = dates;
  if (start > end) throw Error("Reversed Registrar interval");
  return { start, end };
}
function heading(table: Element) {
  let node: Node | null = table;
  while (node && !hasClass(node, "card"))
    node = "parentNode" in node ? node.parentNode : null;
  if (!node) return "";
  const header = children(node).find((child) => hasClass(child, "card-header"));
  return header ? cellText(header) : "";
}
const cells = (row: Element) =>
  children(row)
    .filter(
      (n): n is Element => isElement(n) && ["th", "td"].includes(n.tagName),
    )
    .map(cellText);
const absent = (text: string) => /^[-–—]+$/.test(text);
const inRange = (r: DateRange, bounds: DateRange) =>
  r.start >= bounds.start && r.end <= bounds.end;
function term(
  rows: string[][],
  column: number,
  year: number,
  key: string,
  academicYear: string,
  summer = false,
): AcademicTerm {
  function required(re: RegExp) {
    const hits = rows.filter((r) => re.test(r[0]));
    if (hits.length !== 1 || !hits[0][column])
      throw Error("Missing or ambiguous Registrar row: " + re);
    return hits[0][column];
  }
  const start = range(required(/^Classes begin$/i), year, true);
  const end = range(required(/^Classes end$/i), year);
  if (start.start !== start.end || end.start !== end.end)
    throw Error("Ambiguous class boundaries");
  const classes = { start: start.start, end: end.end };
  const expectedStart = key.endsWith("Fall") ? "09" : summer ? "05" : "01";
  if (
    classes.start.slice(5, 7) !== expectedStart ||
    days(classes.start, classes.end) < 45 ||
    days(classes.start, classes.end) > 150
  )
    throw Error("Unexpected Registrar term window");
  const exams = summer
    ? undefined
    : range(required(/^Final examinations$/i), year);
  if (exams && (exams.start < classes.end || days(classes.end, exams.end) > 45))
    throw Error("Unexpected exam window");
  const recess = required(/^Mid-?term recess$/i);
  if (absent(recess)) throw Error("Missing standard term recess");
  const exceptions = rows
    .filter(
      ([label]) =>
        /^Mid-?term recess$/i.test(label) ||
        /\bno (?:class(?:es)?|assessments.*class)\b/i.test(label),
    )
    .flatMap(([label, ...values]) => {
      const value = values[column - 1];
      if (!value) throw Error("Missing exception column");
      if (absent(value)) return [];
      const dates = range(value, year);
      if (!inRange(dates, classes) || days(dates.start, dates.end) > 21)
        throw Error("Invalid exception interval");
      return [{ ...dates, label }];
    });
  if (exceptions.length < 2) throw Error("Incomplete non-teaching dates");
  return {
    key,
    session: summer ? "full-term" : "standard",
    academicYear,
    classes,
    ...(exams ? { exams } : {}),
    exceptions,
  };
}
export function parseRegistrar(html: string): AcademicTerm[] {
  const terms: AcademicTerm[] = [];
  for (const table of elements(parse(html), "table")) {
    const rows = elements(table, "tr").map(cells);
    const headers = rows.shift() || [];
    const label = heading(table);
    const fall = label.match(
      /^Fall\/winter term (20\d{2})[-–](\d{2}|20\d{2})$/i,
    );
    const summer = label.match(/^Spring\/summer term (20\d{2})$/i);
    if (
      fall &&
      /^Fall Term\b/i.test(headers[1] || "") &&
      /^Winter Term\b/i.test(headers[2] || "")
    ) {
      const year = +fall[1];
      if (Number(fall[2]) % 100 !== (year + 1) % 100)
        throw Error("Invalid academic year");
      const academicYear = `${year}-${year + 1}`;
      terms.push(term(rows, 1, year, year + " Fall", academicYear));
      terms.push(term(rows, 2, year + 1, year + 1 + " Winter", academicYear));
    } else if (summer && /^Full-Term Courses\b/i.test(headers[3] || "")) {
      const year = +summer[1];
      terms.push(
        term(
          rows,
          3,
          year,
          year + " Spring/Summer",
          `${year - 1}-${year}`,
          true,
        ),
      );
    }
  }
  if (
    terms.length < 3 ||
    new Set(terms.map((t) => t.key)).size !== terms.length ||
    !terms.some((t) => t.session === "standard") ||
    !terms.some((t) => t.session === "full-term")
  )
    throw Error("Incomplete or ambiguous Registrar calendar");
  return terms.sort((a, b) => a.key.localeCompare(b.key));
}
