import {
  portalRecord,
  observationKey,
  observedMetadata,
} from "./record-contract.js";
import { validPortalQuery } from "./portal-link.js";
import {
  courseCandidates,
  courseNumberPattern,
  subjectPattern,
} from "./course-code.js";
// Pure parser. The browser collector supplies only public-facing headings,
// structured table cells and visibly linked course materials.
export const sources = ["Avenue", "Mosaic", "ChildsMath"];
const months = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
const key = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
const invalid = /\b(tba|tbd|tentative|cancelled|canceled|postponed)\b/i;
const safeDate = (y, m, d) => {
  const iso = [y, String(m).padStart(2, "0"), String(d).padStart(2, "0")].join(
    "-",
  );
  if (
    !Number.isFinite(Date.parse(iso)) ||
    new Date(iso).toISOString().slice(0, 10) !== iso
  )
    return "";
  return iso;
};
export function termConfirmed(text, cfg) {
  const matches = [
    ...text.matchAll(
      /\b(winter|fall|spring\s*\/\s*summer|spring|summer)\s*[- ]?\s*(20\d{2})\b|\b(20\d{2})\s*[- ]?\s*(winter|fall|spring\s*\/\s*summer|spring|summer)\b/gi,
    ),
  ];
  const shortTerms = [
    ...text.matchAll(
      new RegExp(
        "\\b" +
          subjectPattern +
          "\\s+" +
          courseNumberPattern +
          "(?:/" +
          courseNumberPattern +
          ")?\\s+([FW])(\\d{2})\\b",
        "gi",
      ),
    ),
  ];
  if (!matches.length && !shortTerms.length) return null;
  const portalStart = cfg.portalStart || cfg.start;
  const season =
    +portalStart.slice(5, 7) <= 4
      ? "winter"
      : +portalStart.slice(5, 7) <= 8
        ? "summer"
        : "fall";
  return (
    shortTerms.every(
      (m) =>
        "20" + m[2] === portalStart.slice(0, 4) &&
        (m[1].toUpperCase() === "F" ? "fall" : "winter") === season,
    ) &&
    matches.every(
      (m) =>
        (m[2] || m[3]) === portalStart.slice(0, 4) &&
        (season === "summer"
          ? /spring|summer/i.test(m[1] || m[4])
          : (m[1] || m[4]).toLowerCase() === season),
    )
  );
}

export function parseDate(
  input,
  cfg,
  confirmed = false,
  release = false,
  closing = false,
) {
  const s = String(input || "").trim();
  if (!s || invalid.test(s) || /\b(?:UTC|GMT)\s*[+-]\d/i.test(s)) return null;
  const dates = [
    ...s.matchAll(
      /\b(20\d\d)[-\/](\d{1,2})[-\/](\d{1,2})\b|\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\b|\b(\d{1,2})(?:st|nd|rd|th)?\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?(?:,?\s+(20\d{2}))?\b/gi,
    ),
  ];
  if (dates.length !== 1) return null;
  const m = dates[0];
  const year = m[1] || m[6] || m[9];
  if (!year && !confirmed) return null;
  const candidates = (
    year
      ? [Number(year)]
      : [...new Set([+cfg.start.slice(0, 4), +cfg.finish.slice(0, 4)])]
  )
    .map((y) =>
      safeDate(
        y,
        m[2]
          ? +m[2]
          : months.indexOf((m[4] || m[8]).slice(0, 3).toLowerCase()) + 1,
        +(m[3] || m[5] || m[7]),
      ),
    )
    .filter(Boolean);
  const clock = parseTime(s);
  if (/\b\d{1,2}:\d{2}\b/.test(s) && !clock) return null;
  const offsets = {
    EST: "-05:00",
    EDT: "-04:00",
    PST: "-08:00",
    PDT: "-07:00",
    UTC: "+00:00",
    GMT: "+00:00",
  };
  const labels = [
    ...new Set(
      (s.match(/\b(?:EST|EDT|PST|PDT|UTC|GMT)\b/gi) || []).map((x) =>
        x.toUpperCase(),
      ),
    ),
  ];
  if (labels.length > 1) return null;
  const local = candidates
    .map((date) => {
      if (!clock || !labels.length) return { date, time: clock || "" };
      const instant = new Date(date + "T" + clock + ":00" + offsets[labels[0]]);
      const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-CA", {
          timeZone: cfg.zone || "America/Toronto",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        })
          .formatToParts(instant)
          .map((p) => [p.type, p.value]),
      );
      return {
        date: parts.year + "-" + parts.month + "-" + parts.day,
        time: parts.hour + ":" + parts.minute,
      };
    })
    .filter(
      (p) =>
        (release || p.date >= cfg.start) && (closing || p.date <= cfg.finish),
    );
  return local.length === 1 ? local[0] : null;
}
function parseTime(s) {
  const m = String(s || "").match(
    /\b(\d{1,2}):(\d{2})\s*(a\.?m\.?|p\.?m\.?)?\b/i,
  );
  if (!m) return "";
  let h = +m[1];
  if (m[3]) {
    if (h < 1 || h > 12) return "";
    h = (h % 12) + (m[3].toLowerCase().startsWith("p") ? 12 : 0);
  }
  if (h > 23 || +m[2] > 59) return "";
  return String(h).padStart(2, "0") + ":" + m[2];
}
export function course(text, cfg) {
  const raw = String(text || "").toUpperCase();
  const excluded = (code) =>
    (cfg.excludedCourses || []).some((c) => key(c) === key(code));
  // Shared Avenue shells can explicitly identify the enrolled course after
  // the combined title (e.g. "All Sections of … - MATH 1ZB3").
  // Do not infer a member of a combined shell without that label or enrolment.
  const explicit = raw.match(
    new RegExp(
      "\\bALL SECTIONS OF\\b[^,]*?\\s[-–—]\\s*(" +
        subjectPattern +
        ")\\s+(" +
        courseNumberPattern +
        ")(?=\\s*(?:,|$|[-–—]))",
    ),
  );
  if (explicit) {
    const code = explicit[1] + " " + explicit[2];
    if (excluded(code)) return "";
    return (
      cfg.courses.find((c) => key(c) === key(code)) ||
      (cfg.discover ? code : "")
    );
  }
  const candidates = courseCandidates(raw);
  const s = raw.replace(/[^A-Z0-9]+/g, " ").trim();
  const matched = cfg.courses.filter((c) => {
    const parts = c.toUpperCase().match(/[A-Z0-9]+/g) || [];
    if (!parts.length) return false;
    return (
      candidates.some((candidate) => key(candidate) === key(c)) ||
      new RegExp("(?:^| )" + parts.join(" *") + "(?: |$)").test(s)
    );
  });
  if (matched.length === 1) return excluded(matched[0]) ? "" : matched[0];
  if (matched.length || !cfg.discover) return "";
  if (candidates.length !== 1) return "";
  const code = candidates[0];
  return excluded(code) ? "" : code;
}
// Select only safe listing links already exposed by the collector. On the
// Brightspace homepage, unrelated news headings can mention multiple terms.
export function navigationTargets(page, cfg, source) {
  if (page.status !== "visible") return [];
  const context = page.verifiedCourse
    ? page.verifiedCourse
    : source === "Avenue" && course(page.title, cfg)
      ? page.title
      : [page.title, ...(page.headings || [])].join(" ");
  const selected = termConfirmed(page.selectedTerm || "", cfg);
  return (page.navigation || []).filter((item) => {
    const label = item.courseHome ? item.title : context;
    const term = termConfirmed(label, cfg);
    const c = course(label, cfg);
    if (!c || term === false) return false;
    if (item.courseHome)
      return (
        term === true ||
        (term === null &&
          selected !== false &&
          (cfg.courses.includes(c) || selected === true))
      );
    return source === "Avenue" || term === true || !!page.verifiedCourse;
  });
}
function kind(title, source, quizList = false) {
  if (source === "Mosaic") return "Class";
  const exam = /\b(?:exam(?:ination)?|test|quiz)\b/i;
  if (
    /\b(?:practice|sample|study guide|review sheet|rubric|instructions)\b/i.test(
      title,
    ) &&
    !quizList
  )
    return "Assignment";
  // "Final report", "final project", and "midterm reflection" are not exams.
  if (/\bfinal\b/i.test(title) && (exam.test(title) || /^final$/i.test(title)))
    return "Final";
  if (
    /\bmid[ -]?term\b/i.test(title) &&
    (exam.test(title) || /^mid[ -]?term(?:\s+\d+)?$/i.test(title))
  )
    return "Midterm";
  if (/\b(syllabus|course outline)\b/i.test(title)) return "Syllabus";
  if (
    quizList ||
    (exam.test(title) &&
      !/\b(?:practice|sample|study guide|review sheet|rubric|instructions)\b/i.test(
        title,
      ))
  )
    return "Test";
  return "Assignment";
}
function hash(s) {
  let a = 2166136261;
  for (const c of s) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return (a >>> 0).toString(16);
}
const stableId = (c, t, n) => hash(c + "|" + t + "|" + key(n));
function field(headers, patterns) {
  return headers.findIndex((h) => patterns.some((p) => p.test(h.trim())));
}
function cell(row, i) {
  return i >= 0 ? row[i]?.text || "" : "";
}
function safeLink(s, source) {
  try {
    const u = new URL(s);
    const allowed =
      source === "Avenue"
        ? ["avenue.cllmcmaster.ca", "avenue.mcmaster.ca"]
        : source === "ChildsMath"
          ? ["www.childsmath.ca", "childsmath.ca"]
          : [
              "timetabletooutlook.mcmaster.ca",
              "csprd.mcmaster.ca",
              "mytimetable.mcmaster.ca",
              "mosaic.mcmaster.ca",
            ];
    if (
      u.protocol !== "https:" ||
      !allowed.includes(u.hostname) ||
      u.username ||
      u.password ||
      u.port ||
      /login|logout|auth|session|token|attempt|submit|question/i.test(
        u.pathname,
      )
    )
      return "";
    u.hash = "";
    // Keep only known numeric resource identifiers. Reject rather than transform unknown stateful links.
    if (!validPortalQuery(u, source)) return "";
    return u.href;
  } catch {
    return "";
  }
}
const daysOfWeek = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 0 };
function weekdays(value) {
  const v = String(value || "").toLowerCase();
  const names = [
    ...v.matchAll(
      /\b(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/g,
    ),
  ].map((m) => daysOfWeek[m[1].slice(0, 3)]);
  if (names.length) return new Set(names);
  const abbreviations = {
    m: 1,
    mo: 1,
    t: 2,
    tu: 2,
    w: 3,
    we: 3,
    r: 4,
    th: 4,
    f: 5,
    fr: 5,
    sa: 6,
    su: 0,
  };
  const parts = v.split(/[\s,;/]+/).filter(Boolean);
  if (parts.length && parts.every((p) => p in abbreviations))
    return new Set(parts.map((p) => abbreviations[p]));
  // Mosaic often renders MoWeFr or TuTh with no separators.
  const compact = v.match(/^(?:mo|tu|we|th|fr|sa|su)+$/);
  return compact
    ? new Set(v.match(/../g).map((p) => abbreviations[p]))
    : new Set();
}
function mosaic(table, cfg, context, confirmed) {
  const h = table.headers,
    out = [];
  const ci = field(h, [
    /^course(?: code| name| number| details)?$/i,
    /^subject(?: and catalog(?: number)?)?$/i,
    /^class(?: name)?$/i,
  ]);
  const si = field(h, [/^start date$/i, /^from date$/i, /^date$/i]);
  const ei = field(h, [/^end date$/i, /^to date$/i]);
  const st = field(h, [/^(?:meeting |class )?start time$/i, /^start$/i]);
  const et = field(h, [/^(?:meeting |class )?end time$/i, /^end$/i]);
  const di = field(h, [
    /^days?( of week)?$/i,
    /^meeting days?$/i,
    /^weekday$/i,
    /^frequency$/i,
  ]);
  const ri = field(h, [
    /^room$/i,
    /^location$/i,
    /^classroom$/i,
    /^facility$/i,
  ]);
  const ti = field(h, [
    /^component$/i,
    /^type$/i,
    /^class type$/i,
    /^section$/i,
  ]);
  const period = field(h, [/^time$/i, /^meeting time$/i, /^class time$/i]);
  // Timetable to Outlook uses line breaks inside cells for multiple lecture patterns.
  // Require equally aligned meeting columns rather than guessing combinations.
  const expanded = table.rows.flatMap((row) => {
    const columns = [si, ei, st, et, di, ri].filter((i) => i >= 0);
    const parts = columns.map((i) =>
      cell(row, i)
        .split(/\n+/)
        .map((x) => x.trim())
        .filter(Boolean),
    );
    const n = Math.max(1, ...parts.map((x) => x.length));
    if (n === 1) return [row];
    if (parts.some((x) => x.length !== n && x.length !== 1)) return [];
    return Array.from({ length: n }, (_, k) =>
      row.map((v, i) => {
        const a = parts[columns.indexOf(i)];
        return a ? { ...v, text: a.length === 1 ? a[0] : a[k] } : v;
      }),
    );
  });
  const ordinals = new Map();
  for (const row of expanded) {
    const c =
      course(cell(row, ci) || row.map((x) => x.text).join(" "), cfg) || context;
    const range = {
      ...cfg,
      start: cfg.start.slice(0, 4) + "-01-01",
      finish: cfg.finish.slice(0, 4) + "-12-31",
    };
    const from = parseDate(cell(row, si), range, confirmed),
      to = ei >= 0 ? parseDate(cell(row, ei), range, confirmed) : from;
    const times = cell(row, period).match(/\d{1,2}:\d{2}\s*(?:[ap]m)?/gi) || [];
    const a = parseTime(cell(row, st) || times[0]),
      b = parseTime(cell(row, et) || times[1]);
    if (!c || !from || !to || !a || !b || a >= b || from.date > to.date)
      continue;
    const days = weekdays(cell(row, di));
    if (from.date !== to.date && !days.size) continue;
    const section = cell(row, ti);
    const component = /^C\d/i.test(section)
      ? "Lecture"
      : /^L\d/i.test(section)
        ? "Laboratory"
        : /^T\d/i.test(section)
          ? "Tutorial"
          : section || "Class";
    const title = (
      c +
      " " +
      component +
      (/^[CLT]\d/i.test(section) ? " " + section : "")
    ).slice(0, 160);
    const room = cell(row, ri).slice(0, 100);
    const pattern = title + "|" + [...days].sort().join(",");
    const ordinal = (ordinals.get(pattern) || 0) + 1;
    ordinals.set(pattern, ordinal);
    const id = stableId(c, "Class", pattern + "|" + ordinal);
    for (
      let stamp = Math.max(Date.parse(from.date), Date.parse(cfg.start));
      stamp <= Math.min(Date.parse(to.date), Date.parse(cfg.finish));
      stamp += 86400000
    ) {
      const date = new Date(stamp);
      if (days.size && !days.has(date.getUTCDay())) continue;
      if (
        from.date !== to.date &&
        cfg.nonTeachingDates?.includes(date.toISOString().slice(0, 10))
      )
        continue;
      out.push({
        course: c,
        title,
        type: "Class",
        sourceId: id,
        schedulePattern: from.date !== to.date || undefined,
        date: date.toISOString().slice(0, 10),
        time: a,
        end: b,
        room,
      });
    }
  }
  return out;
}

// Only term-confirmed listing labels can create a course with no dated work.
export function discoverPage(page, cfg, source) {
  if (!cfg.discover || page.status !== "visible") return [];
  const context = [page.title, ...page.headings].join(" ");
  const confirmed = termConfirmed(page.selectedTerm || context, cfg);
  if (confirmed === false && source !== "Avenue" && source !== "ChildsMath")
    return [];
  const result = [];
  const push = (text) => {
    const c = course(text, cfg);
    if (c) result.push(c);
  };
  if (confirmed === true) {
    if (source === "Mosaic") {
      for (const row of page.grid || []) push(row.text);
      for (const table of page.tables || []) {
        const ci = field(table.headers, [
          /^course(?: code| name| number| details)?$/i,
          /^subject(?: and catalog(?: number)?)?$/i,
          /^class(?: name)?$/i,
        ]);
        if (ci >= 0) for (const row of table.rows) push(cell(row, ci));
      }
    } else if (page.pageKind !== "roster") push(context);
  }
  if (source === "Avenue" || source === "ChildsMath")
    for (const item of page.navigation || []) {
      const term = termConfirmed(item.title, cfg);
      if (
        item.courseHome &&
        (term === true || (term === null && confirmed === true))
      )
        push(item.title);
    }
  return [...new Set(result)];
}
export function parsePage(page, cfg, source) {
  if (!page || page.status !== "visible") return [];
  const contextText = [page.title, ...(page.headings || [])].join(" ");
  // A Brightspace assessment listing belongs to the course in its document
  // title. Other headings can come from the global course switcher and should
  // not override the current listing's identity or introduce another term.
  const listCourse =
    source === "Avenue" && page.pageKind === "dates"
      ? course(page.title, cfg)
      : "";
  const labelled =
    source === "Avenue" ? course(page.title, cfg) : course(contextText, cfg);
  const titleTerm =
    labelled || page.verifiedCourse
      ? termConfirmed(source === "Avenue" ? page.title : contextText, cfg)
      : null;
  if (
    page.verifiedCourse &&
    (titleTerm === false ||
      (labelled && labelled !== page.verifiedCourse) ||
      (source === "Avenue" &&
        page.pageKind === "dates" &&
        listCourse !== page.verifiedCourse))
  )
    return [];
  const confirmed = page.verifiedCourse
    ? true
    : listCourse
      ? titleTerm
      : termConfirmed(page.selectedTerm || contextText, cfg);
  if (confirmed === false) return [];
  const context = page.verifiedCourse || listCourse || course(contextText, cfg);
  const quizList =
    source === "Avenue" &&
    (page.assessmentKind === "quiz" ||
      /^Quizzes\s*[-:]|[-:]\s*Quizzes$/i.test(page.title));
  const out = [];
  if (source === "Mosaic")
    for (const event of page.grid || []) {
      const c = course(event.text, cfg);
      const date = parseDate(event.day, cfg, confirmed === true);
      const day = event.day.match(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/i)?.[1];
      if (
        !c ||
        !date ||
        !day ||
        daysOfWeek[day.toLowerCase()] !== new Date(date.date).getUTCDay()
      )
        continue;
      const times = [...event.text.matchAll(/\b\d{1,2}:\d{2}\s*(?:[ap]m)?/gi)];
      if (times.length !== 2) continue;
      const a = parseTime(times[0][0]),
        b = parseTime(times[1][0]);
      if (!a || !b || a >= b) continue;
      const component =
        event.text.match(
          /\b(Lecture|Laboratory|Tutorial|Seminar|Lab)\b/i,
        )?.[0] || "Class";
      const section = event.text.match(/\b[CLT]\d{2}\b/i)?.[0] || "";
      const title = [c, component, section].filter(Boolean).join(" ");
      const tail = event.text
        .slice(times[1].index + times[1][0].length)
        .trim()
        .replace(/^[-,; ]+/, "");
      out.push({
        course: c,
        title,
        type: "Class",
        sourceId: stableId(c, "Class", title + " " + a + " " + b),
        date: date.date,
        time: a,
        end: b,
        room: tail.slice(0, 100),
      });
    }
  for (const table of page.tables || []) {
    if (source === "Mosaic") {
      out.push(...mosaic(table, cfg, context, confirmed === true));
      continue;
    }
    const h = table.headers;
    const ni = field(h, [
      /^(assignment|quiz|test|name|title|item|event|assessment|activity|folder|task|deliverable|submission|project|lab report|discussion(?: topic)?|presentation|report|reading)( name| title)?$/i,
    ]);
    const ci = field(h, [/^course(?: code| name)?$/i, /^subject$/i]);
    const dueColumn = field(h, [
      /^(due(?: date)?|deadline(?: date)?)( (?:and|&) time)?$/i,
    ]);
    const di = dueColumn;
    const ciClose = field(h, [
      /^((?:closes?|closing)(?: date)?|end date|available until)( (?:and|&) time)?$/i,
    ]);
    const ti = field(h, [/^(?:due|deadline) time$/i]);
    const closeTime = field(h, [/^(?:closing|closes?|end) time$/i]);
    const ai = field(h, [
      /^(assigned|release|open|opens|start|available|available from|posted)( date|s)?$/i,
    ]);
    if (ni < 0 || di < 0) continue;
    for (const row of table.rows) {
      const rowCourse = course(cell(row, ci), cfg);
      const owner = page.verifiedCourse || listCourse;
      if (owner && rowCourse && rowCourse !== owner) continue;
      const c = owner || rowCourse || context;
      const title = cell(row, ni).trim().slice(0, 160);
      const due = parseDate(
        [cell(row, di), cell(row, ti)].filter(Boolean).join(" "),
        cfg,
        confirmed === true,
      );
      const release =
        ai >= 0 && cell(row, ai)
          ? parseDate(cell(row, ai), cfg, confirmed === true, true)
          : null;
      if (
        !c ||
        !title ||
        !due ||
        invalid.test(title) ||
        (release && release.date > due.date)
      )
        continue;
      const type = kind(title, source, quizList);
      if (type === "Syllabus") continue;
      const closing =
        ciClose >= 0
          ? parseDate(
              [cell(row, ciClose), cell(row, closeTime)]
                .filter(Boolean)
                .join(" "),
              cfg,
              confirmed === true,
              false,
              true,
            )
          : null;
      out.push({
        course: c,
        title,
        type,
        sourceId: stableId(c, type, title),
        identityConfidence: /** @type {"text"} */ ("text"),
        date: due.date,
        time: due.time,
        assigned: release?.date,
        closingDate: closing?.date,
        closingTime: closing?.time,
        url: safeLink(row[ni]?.href, source),
      });
    }
  }
  // The real Avenue table embeds its due date in the first cell. Real
  // ChildsMath Important Dates uses labelled bullet points with times first.
  const lineCards = [];
  for (const raw of page.datedLines || []) {
    const line = String(raw).trim();
    const m =
      source === "Avenue"
        ? line.match(
            /^([\s\S]{1,160}?)\s+(?:Due on|Due date:|Due:|Deadline:)\s*([^\r\n]+)(?:[\r\n][\s\S]*)?$/i,
          )
        : source === "ChildsMath"
          ? line.match(
              /^((?:Assignment|Test|Quiz|Midterm|Final(?: Exam)?|Matlab Lab|Lab)\s*(?:#?\d+)?)\s*:\s*([\s\S]+)$/i,
            )
          : null;
    if (m)
      lineCards.push({
        title: m[1].trim(),
        due: m[2]
          .trim()
          .split(
            /\b(?:Closes?(?: on)?|Closing date|Available until|End Date|Release(?: date)?|Available from|Opens?)\s*[:–-]?/i,
          )[0],
        closing: line.match(
          /\b(?:Closes?(?: on)?|Closing date|Available until|End Date)\s*[:–-]?\s*([^\r\n]+)/i,
        )?.[1],
        release: line.match(
          /\b(?:Release(?: date)?|Available from|Opens?)\s*[:–-]?\s*([^\r\n]+)/i,
        )?.[1],
      });
  }
  // Modern list/cards: require a visible, explicitly labelled Due date. Never infer a deadline from a release.
  if (source !== "Mosaic")
    for (const card of [...(page.cards || []), ...lineCards]) {
      const cardCourse = course(card.course, cfg);
      const owner = page.verifiedCourse || listCourse;
      if (owner && cardCourse && cardCourse !== owner) continue;
      const c = owner || cardCourse || context;
      const title = card.title.trim().slice(0, 160);
      const due = parseDate(card.due, cfg, confirmed === true);
      if (!c || !title || !due || invalid.test(title)) continue;
      const type = kind(title, source, quizList);
      if (type === "Syllabus") continue;
      const release = card.release
        ? parseDate(card.release, cfg, confirmed === true, true)
        : null;
      const closing = card.closing
        ? parseDate(card.closing, cfg, confirmed === true, false, true)
        : null;
      out.push({
        course: c,
        title,
        type,
        sourceId: stableId(c, type, title),
        identityConfidence: /** @type {"text"} */ ("text"),
        date: due.date,
        time: due.time,
        assigned:
          release && release.date <= due.date ? release.date : undefined,
        available: card.available === true || undefined,
        closingDate: closing?.date,
        closingTime: closing?.time,
        url: safeLink(card.href, source),
      });
    }
  // Undated material links need a confirmed term. The assignment body is never collected.
  if (source !== "Mosaic" && confirmed === true && context)
    for (const link of page.materials || []) {
      const url = safeLink(link.href, source);
      const title = link.title.trim().slice(0, 160);
      if (!url || !title) continue;
      const type =
        /\bsyllabus\b|\bcourse[ _-]+outline\b|^(?:C\d{2}[-_ ]?)*[-_ ]*outline(?:\.pdf)?$/i.test(
          title,
        )
          ? "Syllabus"
          : "Material";
      out.push({
        course: context,
        title,
        type,
        sourceId: stableId(context, type, url),
        identityConfidence: /** @type {"portal"} */ ("portal"),
        url,
      });
    }
  const unique = new Map();
  for (const row of out) {
    const id = JSON.stringify([
      row.course,
      row.type,
      row.sourceId,
      observationKey(row),
      row.url,
      row.room,
    ]);
    const old = unique.get(id);
    unique.set(id, {
      ...old,
      ...row,
      ...observedMetadata(old, row),
    });
  }
  const observedDay = new Intl.DateTimeFormat("sv-SE", {
    timeZone: cfg.zone || "America/Toronto",
  }).format(new Date());
  return [...unique.values()].map((row) =>
    portalRecord({
      ...row,
      ...(row.available === true
        ? {
            availableSince: observedDay,
          }
        : {}),
    }),
  );
}
