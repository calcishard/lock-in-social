import {
  validTermDate,
  isWork,
  newItem,
  todayISO,
  localTime,
  add,
  type Item,
  type Data,
} from "./model";
export function findCourse(s: string, courses: string[], fallback = -1) {
  const text =
    " " + s.toLocaleUpperCase().replace(/[^\p{L}\p{N}]+/gu, " ") + " ";
  const found = courses
    .map((name, i) => ({
      i,
      code: name
        .toLocaleUpperCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim(),
    }))
    .filter(
      ({ code }) =>
        text.includes(" " + code + " ") ||
        text.includes(" " + code.replaceAll(" ", "") + " "),
    );
  if (found.length) return found.length === 1 ? found[0].i : -1;
  return /\b[A-Z]{2,}\s*\d[A-Z][A-Z0-9]\d\b/i.test(s) ? -1 : fallback;
}
export const clean = (s: string) =>
  s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
export function merge(
  data: Data,
  input: Item[],
  force = false,
  catalog = data.courses,
) {
  const items = [...data.items];
  let added = 0,
    updated = 0;
  for (const i of input) {
    if (
      i.c < 0 ||
      !catalog[i.c] ||
      !i.title ||
      !i.type ||
      (isWork(i.type) && !i.date)
    )
      continue;
    const index = items.findIndex(
      (x) =>
        x.c === i.c &&
        x.type === i.type &&
        ((i.external && x.external === i.external) ||
          (i.type === "Class"
            ? x.date === i.date &&
              (x.time === i.time ||
                (clean(i.title)
                  ? clean(x.title) === clean(i.title)
                  : x.title === i.title))
            : clean(i.title)
              ? clean(x.title) === clean(i.title)
              : x.title === i.title)),
    );
    if (index < 0) {
      if (!force && i.external && data.skipIds?.includes(i.external)) continue;
      items.push({ ...i, imported: true });
      added++;
      continue;
    }
    const old = items[index];
    if (old.status === "Attended" || old.status === "Completed") continue;
    const sameChild =
      i.source === "ChildsMath" && i.external && old.external === i.external;
    const next = {
      ...old,
      ...(sameChild ? { title: i.title } : {}),
      ...(i.source === "ChildsMath" && !old.source ? { source: i.source } : {}),
      date: i.date || old.date,
      time:
        i.time ||
        (i.source === "ChildsMath" && i.date && i.date !== old.date
          ? ""
          : old.time),
      end: i.end || old.end,
      room: i.room || old.room,
      url: i.url || old.url,
      weight: i.weight || old.weight,
      notes: old.notes || i.notes,
      external: i.external || old.external,
      assigned: i.sourceKey ? i.assigned : old.assigned,
    };
    if (JSON.stringify(next) !== JSON.stringify(old)) {
      items[index] = next;
      updated++;
    }
  }
  return { data: { ...data, items }, added, updated };
}
function classify(s: string, hasDate: boolean) {
  return !hasDate
    ? "Requirement"
    : /mid.?term/i.test(s)
      ? "Midterm"
      : /final\s*(exam|test)|^final\b/i.test(s)
        ? "Final"
        : /\b(quiz|test|exam)\b/i.test(s)
          ? "Test"
          : "Assignment";
}
const validDate = (d: string) =>
  !!d &&
  Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().slice(0, 10) === d;
export function parseLines(
  text: string,
  source: string,
  c: number,
  data: Data,
) {
  const results: Item[] = [];
  let selected = c;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw
      .replace(/([ap])\.m\./gi, "$1m")
      .replace(/\s+/g, " ")
      .trim();
    if (!line) continue;
    const which = findCourse(line, data.courses, selected);
    if (which < 0) {
      selected = -1;
      continue;
    }
    if (line.length < 65 && findCourse(line, data.courses) >= 0)
      selected = which;
    const url = line.match(/https?:\/\/[^\s\])]+/i)?.[0] || "";
    const body = line.replace(url, "");
    const match = body.match(
      /\b(?:20\d\d[-/]\d{1,2}[-/]\d{1,2}|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+20\d\d)?)\b/i,
    )?.[0];
    const weight = body.match(/(\d+(?:\.\d+)?)\s*%/)?.[1] || "";
    if (!match && !weight && !url) continue;
    const matches: string[] = [];
    if (match) {
      const cleaned = match
        .replace(/(\d)(st|nd|rd|th)/i, "$1")
        .replaceAll("/", "-");
      for (
        let y = +data.start.slice(0, 4);
        y <= +data.finish.slice(0, 4);
        y++
      ) {
        const stamp = Date.parse(
          cleaned + (/20\d\d/.test(cleaned) ? "" : " " + y) + " UTC",
        );
        if (Number.isFinite(stamp)) {
          const d = new Date(stamp).toISOString().slice(0, 10);
          const expected = cleaned.match(
            /^(?:20\d\d-\d{1,2}-|[a-z]+\.?\s+)(\d{1,2})/i,
          )?.[1];
          if (
            expected &&
            +expected === +d.slice(-2) &&
            validTermDate(d, data) &&
            !matches.includes(d)
          )
            matches.push(d);
        }
      }
      if (matches.length !== 1) continue;
    }
    const date = matches[0] || "";
    const hm = body.match(/\b(\d{1,2}):(\d\d)\s*(am|pm)?\b/i);
    const time = hm
      ? String(
          hm[3] ? (+hm[1] % 12) + (/p/i.test(hm[3]) ? 12 : 0) : +hm[1],
        ).padStart(2, "0") +
        ":" +
        hm[2]
      : "";
    const title =
      body
        .replace(data.courses[which], "")
        .replace(match || "", "")
        .replace(hm?.[0] || "", "")
        .replace(/\d+(?:\.\d+)?\s*%/, "")
        .replace(/\b(?:due|at|on|by)\b/gi, "")
        .replace(/^[\s:•\-|]+|[\s:•\-|,]+$/g, "")
        .trim()
        .slice(0, 160) || url;
    const type =
      !date && url
        ? /syllabus|outline/i.test(line)
          ? "Syllabus"
          : "Material"
        : classify(title, !!date);
    if (
      !title ||
      +weight > 100 ||
      (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    )
      continue;
    results.push({
      ...newItem(type, which, todayISO(data.zone)),
      id: crypto.randomUUID(),
      source,
      title,
      time,
      date,
      url,
      weight,
      notes: line.slice(0, 400),
      external: source + ":" + which + ":" + clean(title),
    });
    if (results.length >= 200) break;
  }
  return results;
}
export async function parseCalendar(
  text: string,
  source: string,
  c: number,
  data: Data,
) {
  const { default: ICAL } = await import("ical.js");
  const root = new ICAL.Component(ICAL.parse(text));
  const out: Item[] = [];
  for (const component of root.getAllSubcomponents("vevent")) {
    const ev = new ICAL.Event(component);
    if (
      ev.isRecurrenceException() ||
      component.getFirstPropertyValue("status") === "CANCELLED"
    )
      continue;
    const title = ev.summary || "Event",
      which = findCourse(
        title,
        data.courses,
        findCourse((ev.description || "").slice(0, 320), data.courses, c),
      );
    if (which < 0) continue;
    if (
      c === -2 &&
      source !== "Mosaic" &&
      !/due|deadline|assignment|quiz|exam|midterm|test|submit|closes/i.test(
        title,
      )
    )
      continue;
    const asClass =
      ["Mosaic", "Timetable"].includes(source) &&
      !/\b(exam|test|midterm|quiz|assignment|due)\b/i.test(title);
    const iter = ev.iterator();
    const format = (t: any) => {
      const utc = t.zone?.tzid === "UTC";
      const js = t.toJSDate();
      const date = utc
        ? new Intl.DateTimeFormat("sv-SE", {
            timeZone: data.zone,
          }).format(js)
        : t.toString().slice(0, 10);
      return {
        date,
        time: t.isDate
          ? ""
          : utc
            ? localTime(data.zone, js)
            : t.toString().slice(11, 16),
      };
    };
    for (let n = 0; n < 500; n++) {
      const at = iter.next();
      if (!at) break;
      const instance = ev.getOccurrenceDetails(at);
      const { date, time } = format(instance.startDate),
        end = format(instance.endDate).time;
      if (date > data.finish) break;
      if (date < data.start || (asClass && (!time || !end || end <= time)))
        continue;
      const type = asClass ? "Class" : classify(title, true);
      out.push({
        ...newItem(type, which, todayISO(data.zone)),
        id: crypto.randomUUID(),
        title,
        type,
        source,
        date,
        time,
        end,
        room: ev.location || "",
        group: ev.uid,
        external: ev.uid + (ev.isRecurring() ? date : ""),
        url: String(component.getFirstPropertyValue("url") || "").replace(
          /^(?!https?:\/\/).*/i,
          "",
        ),
        notes: (ev.description || "").slice(0, 500),
      });
      if (out.length >= 450) return out;
    }
  }
  return out;
}
export async function extractFile(file: File) {
  if (file.size > 15000000) throw Error("Choose a file under 15 MB.");
  if (!/\.pdf$/i.test(file.name)) return file.text();
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdf.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const doc = await pdf.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
  }).promise;
  let output = "";
  try {
    for (let p = 1; p <= Math.min(doc.numPages, 60); p++) {
      const text = await (await doc.getPage(p)).getTextContent();
      for (const t of text.items)
        if ("str" in t) output += t.str + (t.hasEOL ? "\n" : " ");
      output += "\n";
    }
  } finally {
    await doc.destroy();
  }
  return output;
}
export function normalize(x: any, data: Data) {
  const catalog = data.courses;
  const c = catalog.indexOf(x.course),
    type = x.type;
  if (
    c < 0 ||
    ![
      "Assignment",
      "Test",
      "Midterm",
      "Final",
      "Class",
      "Material",
      "Requirement",
      "Syllabus",
    ].includes(type) ||
    !x.title?.trim()
  )
    throw Error("Choose a configured course and a valid title and type.");
  const d = x.date || "";
  if ((d || isWork(type) || type === "Class") && !validTermDate(d, data))
    throw Error("Provide a confirmed date within your term.");
  if (
    [x.time, x.end].some((v) => v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) ||
    (type === "Class" && (!x.time || !x.end || x.time >= x.end))
  )
    throw Error("Check time range.");
  if (x.url && !/^https?:\/\//i.test(x.url)) throw Error("Invalid URL");
  if (x.assigned && (!validDate(x.assigned) || (d && x.assigned > d)))
    throw Error("Invalid release date");
  const assigned = validDate(x.assigned) ? x.assigned : todayISO(data.zone);
  return {
    ...newItem(type, c, todayISO(data.zone)),
    id: crypto.randomUUID(),
    c,
    title: x.title.slice(0, 160),
    source: x.source || "Coursework",
    date: d,
    assigned,
    sourceKey: x.assigned || "",
    time: x.time || "",
    end: x.end || "",
    room: x.room || "",
    url: x.url || "",
    notes: (x.notes || "").slice(0, 1800),
    weight: +x.weight > 0 && +x.weight <= 100 ? String(x.weight) : "",
    external:
      (x.source || "Coursework") +
      "|" +
      c +
      "|" +
      (x.sourceId || clean(x.title)) +
      (type === "Class" ? d : ""),
  } as Item;
}
