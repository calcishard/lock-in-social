import { courseNumberPattern } from "./course-code.js";
// Runs in the isolated extension world. No cookies, storage, requests,
// window application globals, hidden fields, assessment contents or raw HTML.
export async function collectVisible(
  source,
  expandMenu = false,
  semesterStart = "",
  numberPattern = courseNumberPattern,
) {
  const coverageReasons = [];
  /** @template T @param {T[]} list @param {number} n @param {string} reason @returns {T[]} */
  const cap = (list, n, reason) => {
    if (list.length > n) coverageReasons.push(reason);
    return list.slice(0, n);
  };
  const path = location.pathname.toLowerCase();
  if (
    source === "Mosaic" &&
    ![
      "csprd.mcmaster.ca",
      "mosaic.mcmaster.ca",
      "timetabletooutlook.mcmaster.ca",
      "mytimetable.mcmaster.ca",
    ].includes(location.hostname)
  )
    return { status: "unavailable" };
  if (/login|logout|signin|signout|auth/.test(path))
    return { status: "sign_in" };
  if (
    /attempt|submit|question|assessment_attempt|quiz_start|takequiz/.test(path)
  )
    return { status: "unavailable" };
  // The ChildsMath course-selection and information pages are the only
  // supported routes; never inspect an open assignment, answers or marks page.
  if (
    source === "ChildsMath" &&
    !/^\/childsa\/forms\/(?:main_intro\.php|[a-z0-9]+stuff\/(?:student_admin|announce)\.php)$/i.test(
      path,
    )
  )
    return { status: "unavailable" };
  const title = document.title.slice(0, 240);
  const pageKind =
    source === "Avenue"
      ? /\/d2l\/home\/\d+/.test(path)
        ? "course"
        : /\/d2l\/home/.test(path)
          ? "roster"
          : /\/lms\/(?:dropbox|quizzing)/.test(path)
            ? "dates"
            : "content"
      : source === "ChildsMath"
        ? /main_intro/.test(path)
          ? "roster"
          : /student_admin/.test(path)
            ? "course"
            : "dates"
        : "schedule";
  const visible = (e) =>
    !!(
      e &&
      e.getClientRects().length &&
      getComputedStyle(e).visibility !== "hidden"
    );
  const text = (e, n = 300) =>
    String(e?.innerText || e?.textContent || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, n);
  // Prioritize the actual roster and navigation component trees over unrelated
  // homepage widgets. The old breadth-first cap never reached enrollment cards.
  function shadowRoots(rootDocument = document) {
    const roots = [],
      urgent = [rootDocument],
      other = [],
      seen = new Set();
    while ((urgent.length || other.length) && roots.length < 450) {
      const root = urgent.shift() || other.shift();
      if (seen.has(root)) continue;
      seen.add(root);
      roots.push(root);
      for (const e of root.querySelectorAll("*"))
        if (e.shadowRoot) {
          const priority =
            /D2L-(?:MY-COURSES|CARD|NAVIGATION|DROPDOWN|MENU|TAB)/.test(
              e.tagName,
            );
          (priority ? urgent : other).push(e.shadowRoot);
        }
    }
    if (urgent.length || other.length) coverageReasons.push("shadow root cap");
    return roots;
  }
  let roots = shadowRoots();
  const all = (s) =>
    roots.flatMap((r) => [...r.querySelectorAll(s)]).filter(visible);
  // Only on temporary course home tabs, expand the ordinary navigation menu.
  // We never click an assignment, quiz, attempt or assessment action.
  if (source === "Avenue" && expandMenu && /^\/d2l\/home\/\d+\/?$/.test(path)) {
    const menu = all(
      'button[aria-haspopup="true"][aria-expanded="false"]',
    ).find((e) => text(e, 60) === "Assessments");
    if (menu) {
      menu.click();
      await new Promise((resolve) => setTimeout(resolve, 700));
      roots = shadowRoots();
    }
  }
  // Avenue defaults to the current term even when the planner is set to the
  // next one. Select the exact visible semester tab on our temporary roster.
  const termLabel = (e) =>
    // Brightspace d2l-tab hosts have empty innerText; their visible shadow
    // label comes from the text/title attributes.
    text(e, 100) ||
    e.getAttribute("aria-label") ||
    e.getAttribute("text") ||
    e.getAttribute("title") ||
    "";

  const normalizedTerm = (s) => {
    const m = s
      .trim()
      .match(
        /^(?:(20\d{2})\s+(Winter|Fall|Spring(?:\s*\/\s*Summer)?|Summer)|(Winter|Fall|Spring(?:\s*\/\s*Summer)?|Summer)\s+(20\d{2}))(?:\s+Term)?$/i,
      );
    if (!m) return "";
    const season = (m[2] || m[3]).toLowerCase();
    return (
      (m[1] || m[4]) + " " + (/spring|summer/.test(season) ? "summer" : season)
    );
  };
  const selectedTermLabel = () =>
    all('[aria-selected="true"],[aria-current="true"],d2l-tab[selected]')
      .map(termLabel)
      .find((s) => normalizedTerm(s));
  if (source === "Avenue" && pageKind === "roster" && semesterStart) {
    const month = Number(semesterStart.slice(5, 7));
    const target =
      semesterStart.slice(0, 4) +
      " " +
      (month <= 4 ? "winter" : month <= 8 ? "summer" : "fall");
    // The course widget and its shadow roots are loaded asynchronously.
    for (let attempt = 0; attempt < 5; attempt++) {
      const tab = all('[role="tab"],d2l-tab').find(
        (e) => normalizedTerm(termLabel(e)) === target,
      );
      if (tab) {
        if (normalizedTerm(selectedTermLabel() || "") !== target) tab.click();
        // The tab may select before its asynchronous course cards render.
        // Wait for the intended selection and an actual matching card.
        for (let poll = 0; poll < 8; poll++) {
          roots = shadowRoots();
          if (
            normalizedTerm(selectedTermLabel() || "") === target &&
            all("a[href]").some((a) => {
              if (
                !/\/d2l\/home\/\d+\/?$/.test(
                  new URL(a.href, location.href).pathname,
                )
              )
                return false;
              const label = a.getAttribute("aria-label") || text(a, 300);
              return (
                label.toLowerCase().includes(target) ||
                label
                  .toLowerCase()
                  .includes(target.split(" ").reverse().join(" "))
              );
            })
          )
            break;
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
      roots = shadowRoots();
    }
  }
  const headings = all("h1,h2,h3,[role=heading],d2l-navigation-course-selector")
    .slice(0, 24)
    .map((e) => text(e, 180));
  if (source === "Mosaic") {
    // Visible selected term / page labels, not hidden input or form state.
    for (const e of all("select,span,label,b,strong,h4")) {
      const value =
        e.tagName === "SELECT"
          ? e.selectedOptions[0]?.textContent || ""
          : text(e, 100);
      if (
        /^(?:Your Timetable - )?(?:20\d{2}\s+(?:Winter|Fall|Spring|Summer)|(?:Winter|Fall|Spring|Summer)\s+20\d{2})(?:\s+Term)?$/i.test(
          value.trim(),
        )
      )
        headings.push(value.trim());
    }
  }
  // The ChildsMath information page puts the selected course in a banner,
  // rather than in an h1. Keep only the course code and term, not the banner.
  const infoPanel =
    source === "ChildsMath" && /\/(?:announce|student_admin)\.php$/i.test(path)
      ? document.querySelector("#column2")
      : null;
  if (infoPanel && visible(infoPanel)) {
    const courseLabel = String(infoPanel.innerText || "").match(
      new RegExp(
        "\\b[A-Z]{2,12}\\s+" +
          numberPattern +
          "(?:/" +
          numberPattern +
          ")?\\s+[FW]\\d{2}\\b",
        "i",
      ),
    );
    if (courseLabel) headings.push(courseLabel[0]);
  }
  const selectedTerm =
    source === "Avenue"
      ? selectedTermLabel()
      : source === "Mosaic"
        ? headings
            .map((h) => h.replace(/^Your Timetable - /i, ""))
            .find((h) => normalizedTerm(h))
        : undefined;
  const availableTerms =
    source === "Avenue" && pageKind === "roster"
      ? [
          ...new Set(
            all('[role="tab"],d2l-tab')
              .map(termLabel)
              .filter((s) => normalizedTerm(s)),
          ),
        ].slice(0, 12)
      : undefined;
  const context = [title, ...headings].join(" ");
  if (
    source === "Mosaic" &&
    !(
      /timetable|class schedule|meeting schedule|my schedule|weekly schedule/i.test(
        context,
      ) || location.hostname === "timetabletooutlook.mcmaster.ca"
    )
  )
    return { status: "unavailable" };
  // Only listing pages; do not read assessment question pages even if their URL is generic.
  if (
    source === "Avenue" &&
    !/^\/d2l\/(?:home(?:\/\d+)?\/?|le\/content\/\d+\/home\/?|le\/lessons\/\d+(?:\/units\/\d+)?\/?|lms\/(?:dropbox\/(?:user\/folders_list|dropbox)|quizzing\/(?:user\/quizzes_list|quizzing))\.d2l)$/.test(
      path,
    )
  )
    return { status: "unavailable" };
  if (
    source === "Avenue" &&
    /\/lms\//.test(path) &&
    [...new URL(location.href).searchParams].some(
      ([k, v]) => !/^(ou|isprv)$/i.test(k) || !/^\d{1,12}$/.test(v),
    )
  )
    return { status: "unavailable" };
  if (
    source === "ChildsMath" &&
    !/important dates|assignment(?:s| list| due dates)|test dates|my courses|course list|course selection|childsmath|student admin page|intro page|course information/i.test(
      context,
    )
  )
    return { status: "unavailable" };
  if (
    /\b(?:question \d+|attempt in progress|submit quiz|assessment attempt)\b/i.test(
      context,
    )
  )
    return { status: "unavailable" };
  const tables = [],
    grid = [];
  // Map calendar columns using real table row/column spans; only import the
  // explicitly displayed dates. Never extrapolate a weekly view across a term.
  if (source === "Mosaic")
    for (const table of cap(all("table"), 35, "table cap")) {
      const rows = [...table.rows];
      if (rows.length > 10000) {
        coverageReasons.push("table row cap");
        continue;
      }
      const occupied = [],
        days = new Map();
      for (let y = 0; y < rows.length; y++) {
        occupied[y] ||= [];
        let x = 0;
        for (const cell of rows[y].cells) {
          while (occupied[y][x]) x++;
          const width = Math.min(cell.colSpan || 1, 24),
            height = Math.min(cell.rowSpan || 1, 250);
          const value = text(cell, 550);
          if (
            width === 1 &&
            /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?:day|sday|nesday|rsday|urday)?\b/i.test(
              value,
            ) &&
            /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}\b/i.test(
              value,
            ) &&
            value.length < 65
          )
            days.set(x, value);
          else if (
            width === 1 &&
            days.has(x) &&
            new RegExp("\\b[A-Z]{2,12}\\s*" + numberPattern + "\\b", "i").test(
              value,
            ) &&
            /\d{1,2}:\d{2}/.test(value)
          )
            grid.push({ day: days.get(x), text: value });
          for (let a = y; a < Math.min(rows.length, y + height); a++) {
            occupied[a] ||= [];
            for (let b = x; b < x + width; b++) occupied[a][b] = true;
          }
          x += width;
        }
      }
    }
  const safeHref = (a) => {
    if (!a || !visible(a)) return "";
    try {
      const u = new URL(a.href, location.href);
      if (
        u.origin !== location.origin ||
        u.protocol !== "https:" ||
        u.username ||
        u.password ||
        /login|logout|auth|session|token|attempt|submit|question/i.test(
          u.pathname,
        ) ||
        (source === "ChildsMath"
          ? !/^\/childsa\/forms\/[a-z0-9]+stuff\/announce\.php$/i.test(
              u.pathname,
            ) ||
            !(
              !u.search ||
              (u.searchParams.size === 1 &&
                u.searchParams.has("comp") &&
                /^(?:\d{1,3}|dates)$/.test(u.searchParams.get("comp"))) ||
              (u.searchParams.size === 1 &&
                u.searchParams.has("get_content") &&
                /^\d{1,9}$/.test(u.searchParams.get("get_content"))) ||
              (u.searchParams.size === 2 &&
                u.searchParams.has("get_group_content") &&
                u.searchParams.has("group_number") &&
                /^\d{1,9}$/.test(u.searchParams.get("get_group_content")) &&
                /^\d{1,9}$/.test(u.searchParams.get("group_number")))
            )
          : [...u.searchParams].some(
              ([k, v]) =>
                !/^(ou|id|file|module|page|assign)$/i.test(k) ||
                !/^\d{1,12}$/.test(v),
            ))
      )
        return "";
      u.hash = "";
      return u.href;
    } catch {
      return "";
    }
  };
  const linkOf = (e) => safeHref(e?.querySelector("a[href]"));
  for (const table of cap(
    all("table,[role=table],d2l-table"),
    30,
    "table cap",
  )) {
    const rows = [...table.querySelectorAll("tr,[role=row]")].filter(visible);
    const header = rows.find((r) => r.querySelector("th,[role=columnheader]"));
    if (!header) continue;
    const headers = [...header.querySelectorAll("th,[role=columnheader]")].map(
      (e) => text(e, 100),
    );
    if (
      !headers.some((h) =>
        /assignment|quiz|title|name|course|subject|class|due|deadline|start date|time|component|deliverable|submission|task|project|report|discussion|presentation|assessment|activity|reading/i.test(
          h,
        ),
      )
    )
      continue;
    // Explicit assessment lists or schedule grids only.
    if (
      source !== "Mosaic" &&
      !headers.some((h) =>
        /due|deadline|closes?|closing date|end date|available until|submission date/i.test(
          h,
        ),
      )
    )
      continue;
    if (
      source === "Mosaic" &&
      (!headers.some((h) => /^(?:course|subject|class)(?:\s|$)/i.test(h)) ||
        !headers.some((h) => /date|time/i.test(h)))
    )
      continue;
    const relevant =
      /frequency|assignment|quiz|title|name|course|subject|class|due|deadline|closes?|closing date|end date|start|time|component|section|day|room|location|facility|release|open|available|posted|item|event|assessment|activity|folder|type|deliverable|submission|task|project|report|discussion|presentation|reading/i;
    const data = cap(
      rows.filter((r) => r !== header),
      10000,
      "table row cap",
    ).map((r) =>
      [...r.querySelectorAll("td,[role=cell]")].slice(0, 20).map((e, i) =>
        relevant.test(headers[i] || "")
          ? {
              text:
                source === "Mosaic"
                  ? String(e.innerText || e.textContent || "")
                      .trim()
                      .slice(0, 1000)
                  : text(e, 300),
              href: linkOf(e),
            }
          : { text: "" },
      ),
    );
    if (data.length) tables.push({ headers, rows: data });
  }
  if (
    source === "Mosaic" &&
    location.hostname === "timetabletooutlook.mcmaster.ca" &&
    !tables.length &&
    !grid.length
  ) {
    const signIn = all("button,[role=button],a[href]").some((e) =>
      /^sign in$/i.test(text(e, 80)),
    );
    return { status: signIn ? "sign_in" : "unavailable", selectedTerm };
  }
  const cards = [],
    datedLines = [];
  // Brightspace's assignment table stores names and due dates in the first
  // row-header cell. Do not read grades, submissions, feedback or attempts.
  if (
    source === "Avenue" &&
    /\/lms\/(?:dropbox\/(?:user\/folders_list|dropbox)|quizzing\/(?:user\/quizzes_list|quizzing))\.d2l$/i.test(
      path,
    )
  ) {
    for (const table of cap(all("table"), 15, "date table cap")) {
      for (const r of cap([...table.rows], 10000, "date row cap")) {
        const c = r.cells[0];
        if (!visible(c)) continue;
        const value = String(c.innerText || "")
          .trim()
          .slice(0, 500);
        if (/\b(?:Due on\b|Due date:|Due:|Deadline:)/i.test(value))
          datedLines.push(value);
      }
    }
  }
  // Released coursework is also listed on the course admin page. Read only
  // visible numbered headers with an explicit due date, never the link target,
  // progress counter, grades, or unreleased assignment data.
  if (source === "ChildsMath" && pageKind === "course") {
    const label =
      /^(?:Assignment|Test|Quiz|Midterm|Final(?: Exam)?|Matlab Lab|Lab)\s*#?\s*\d+$/i;
    const dueLabel =
      /^((?:Assignment|Test|Quiz|Midterm|Final(?: Exam)?|Matlab Lab|Lab)\s*#?\s*\d+)\s*\(\s*Due date\s*:\s*(.{1,220})\)\s*$/i;
    const entries = [
      ...all("a[href]"),
      ...all("h1,h2,h3,h4,[role=heading],strong,b"),
    ];
    const found = new Set();
    for (const entry of cap(entries, 10000, "grid cap")) {
      const value = String(entry.innerText || "").trim();
      if (!label.test(value) && !dueLabel.test(value)) continue;
      // The link often contains just "Assignment #1"; its visible parent
      // heading contains the due date. Stop after two small ancestors.
      let node = entry;
      for (
        let i = 0;
        node && i < 3 && visible(node);
        i++, node = node.parentElement
      ) {
        const lines = String(node.innerText || "")
          .split(/\r?\n/)
          .map((x) => x.trim())
          .filter(Boolean);
        const first = lines[0] || "";
        const header =
          label.test(first) && /^\(\s*Due date\s*:/i.test(lines[1] || "")
            ? first + " " + lines[1]
            : first;
        const match = header.match(dueLabel);
        if (!match) continue;
        found.add(match[1].trim() + ": " + match[2].trim());
        if (entry.href && label.test(value))
          cards.push({
            title: match[1].trim(),
            due: match[2].trim(),
            available: true,
          });
        break;
      }
    }
    datedLines.push(...found);
  }
  // ChildsMath's Important Dates is a plain list of coursework labels, not a
  // due-date table. Do not visit the adjacent assignment or answer links.
  if (pageKind === "dates" && infoPanel && visible(infoPanel)) {
    const panelText = String(infoPanel.innerText || "");
    if (/Important Dates|Assignment Due Dates|Test Dates/i.test(panelText)) {
      const label =
        /^(?:Assignment|Test|Quiz|Midterm|Final(?: Exam)?|Matlab Lab|Lab)\s*(?:#?\d+)?\s*:\s*.+/i;
      const lines = [...infoPanel.querySelectorAll("li")]
        .filter(visible)
        .map((e) => String(e.innerText || "").trim())
        .concat(panelText.split(/\r?\n/).map((s) => s.trim()));
      for (const value of new Set(lines)) {
        if (value.length <= 400 && label.test(value)) datedLines.push(value);
      }
    }
  }
  if (source === "Avenue" || (source === "ChildsMath" && pageKind === "dates"))
    for (const e of cap(
      all("[role=listitem],li,d2l-card,d2l-list-item"),
      10000,
      "card cap",
    )) {
      const heading = e.querySelector("h2,h3,h4,[role=heading],a[href]");
      if (!heading || !visible(heading)) continue;
      // Require an explicit labelled due date in a compact card, not arbitrary page text.
      const s = text(e, 600);
      const dateValue =
        /((?:(?:Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?),?\s+)?(?:[A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+20\d{2})?|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?(?:,?\s+20\d{2})?|20\d{2}[-/]\d{1,2}[-/]\d{1,2})(?:\s+(?:at\s+)?\d{1,2}:\d{2}\s*(?:AM|PM)?)?(?:\s*\(?(?:EST|EDT|PST|PDT|UTC|GMT)\)?)?)/i
          .source;
      const labelledDate = (label) =>
        s.match(
          new RegExp("\\b(?:" + label + ")\\s*[:–-]?\\s*" + dateValue, "i"),
        )?.[1];
      const due = labelledDate("Due(?: date)?(?: on)?|Deadline");
      if (!due) continue;
      const release = labelledDate("Release(?: date)?|Available from|Opens?");
      const closing = labelledDate(
        "Closes?(?: on)?|Closing date|Available until|End date",
      );
      cards.push({
        title: text(heading, 160),
        due,
        release,
        closing,
        course: text(e.querySelector("[data-course-name],.course-name"), 100),
        href: safeHref(heading) || linkOf(heading),
      });
    }
  const materials = [];
  if (source === "Avenue" && /\/d2l\/le\/(?:content|lessons)\//.test(path)) {
    const owner = path.match(/^\/d2l\/le\/(?:content|lessons)\/(\d+)\b/)?.[1];
    let panel = null;
    let completeContent = false;
    const indexLinks = new Map();
    const indexTopics = new Set();
    const classic = /\/d2l\/le\/content\//.test(path);
    const controls = () =>
      all(
        'button,[role="button"],[role="tab"],d2l-tab,d2l-button,a[href]',
      ).filter((e) => {
        if (!e.href) return true;
        try {
          const u = new URL(e.href, location.href);
          return (
            u.origin === location.origin &&
            u.pathname.toLowerCase() === path &&
            u.search === location.search
          );
        } catch {
          return false;
        }
      });
    const toc = controls().find((e) =>
      /^Table of Contents$/i.test(text(e, 80)),
    );
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const topicKey = (a) => {
      try {
        const u = new URL(a.href, location.href);
        const m = u.pathname.match(
          /^\/d2l\/le\/(?:content\/(\d+)\/viewContent\/(\d+)\/View|lessons\/(\d+)\/topics\/(\d+))\/?$/i,
        );
        return m &&
          u.origin === location.origin &&
          (m[1] || m[3]) === owner &&
          visible(a)
          ? m[2] || m[4]
          : "";
      } catch {
        return "";
      }
    };
    const topics = (root) =>
      [
        ...new Set(
          [...root.querySelectorAll("a[href]")].map(topicKey).filter(Boolean),
        ),
      ]
        .sort()
        .join(",");
    const selected = () =>
      toc?.getAttribute?.("aria-selected") === "true" ||
      toc?.getAttribute?.("aria-current") === "true";
    function targetPanel() {
      if (!toc || !selected()) return null;
      return (
        all('[role="tabpanel"],[aria-labelledby]').find(
          (e) =>
            (toc.id &&
              e
                .getAttribute?.("aria-labelledby")
                ?.split(/\s+/)
                .includes(toc.id)) ||
            (toc.getAttribute?.("aria-controls") &&
              e.id === toc.getAttribute("aria-controls") &&
              /^Table of Contents$/i.test(
                text(e.querySelector?.("h1,h2,h3"), 80),
              )),
        ) || null
      );
    }
    // Leave time for extraction before the worker's 20-second tab deadline.
    const contentDeadline = Date.now() + 17000;
    const busyIndicator =
      '[aria-busy="true"],[role="progressbar"],d2l-loading-spinner,[class*="spinner" i]';
    const loadingLabel = (e) =>
      [text(e, 80), e.getAttribute?.("aria-label"), e.getAttribute?.("title")]
        .filter(Boolean)
        .join(" ");
    const busy = (target) =>
      target.matches(busyIndicator) ||
      [
        ...target.querySelectorAll(
          busyIndicator + ',[role="status"],[aria-label],[title]',
        ),
      ].some(
        (e) =>
          visible(e) &&
          (e.matches(busyIndicator) ||
            (e.getAttribute("role") === "status"
              ? /loading|please wait/i.test(loadingLabel(e))
              : [e.getAttribute("aria-label"), e.getAttribute("title")].some(
                  (label) =>
                    /^\s*(?:loading\b|please wait\b)/i.test(label || ""),
                ))),
      );
    async function settle(previous = null) {
      let last = "",
        stable = 0;
      const deadline = Math.min(contentDeadline, Date.now() + 6000);
      while (Date.now() < deadline) {
        roots = shadowRoots();
        const target = targetPanel();
        const signature = target ? topics(target) : "";
        if (
          target &&
          signature &&
          signature !== previous &&
          signature === last &&
          !busy(target)
        ) {
          if (++stable >= 2) return target;
        } else stable = 0;
        last = signature;
        await pause(80);
      }
      return null;
    }
    function collectIndex(target) {
      for (const link of target.querySelectorAll("a[href]")) {
        const id = topicKey(link);
        if (id) {
          const href = safeHref(link),
            title = text(link, 160);
          if (
            href &&
            title &&
            !/\b(?:submit|start attempt|take quiz)\b/i.test(title)
          ) {
            indexTopics.add(id);
            indexLinks.set(JSON.stringify([id, title]), { href, title });
          }
        }
      }
    }
    // Label and disabled state can change while the same control is loading.
    // Retain its identity through rerenders; an unresolved control is not EOF.
    let paginationControl = null,
      paginationId = "";
    const controlLabel = loadingLabel;
    const loadMore = (e) => /(?:^|\s)load more(?:$|\s)/i.test(controlLabel(e));
    const loading = (e) => /\bloading\b|please wait/i.test(controlLabel(e));
    const disabled = (e) =>
      e.disabled ||
      e.hasAttribute?.("disabled") ||
      e.getAttribute?.("aria-disabled") === "true" ||
      e.getAttribute?.("aria-busy") === "true";
    async function pagination() {
      let quietSince = 0,
        previous = "";
      const deadline = Math.min(contentDeadline, Date.now() + 9000);
      while (Date.now() < deadline) {
        roots = shadowRoots();
        const target = targetPanel();
        const signature = target ? topics(target) : "";
        if (target && signature && !busy(target)) {
          collectIndex(target);
          const controls = [
            ...target.querySelectorAll('button,[role="button"],d2l-button'),
          ].filter(visible);
          const more = controls.find(loadMore);
          const unresolved = controls.some(
            (e) =>
              loading(e) ||
              ((e === paginationControl ||
                (paginationId && e.id === paginationId)) &&
                (!loadMore(e) || disabled(e))),
          );
          if (more) {
            paginationControl = more;
            paginationId = more.id || "";
            quietSince = 0;
            if (!disabled(more) && !loading(more))
              return { target, more, terminal: false };
          } else if (unresolved) quietSince = 0;
          else if (signature === previous) {
            // A renderer may replace the control and insert topics in chunks.
            // Reset the quiet window on every topic change or loading signal.
            if (!quietSince) quietSince = Date.now();
            if (Date.now() - quietSince >= 4000)
              return { target, more: null, terminal: true };
          } else quietSince = 0;
        } else quietSince = 0;
        previous = signature;
        await pause(80);
      }
      return null;
    }
    if (classic && toc && expandMenu) {
      if (!selected()) toc.click();
      panel = await settle();
      if (panel) {
        for (let clicks = 0; clicks < 30; clicks++) {
          collectIndex(panel);
          const state = await pagination();
          if (!state) {
            coverageReasons.push(
              "content pagination terminal state not verified",
            );
            break;
          }
          panel = state.target;
          if (state.terminal) {
            completeContent = true;
            break;
          }
          const more = state.more;
          const before = topics(panel);
          more.click();
          const next = await settle(before);
          if (!next) {
            coverageReasons.push("content pagination did not settle");
            break;
          }
          const newIds = [...next.querySelectorAll("a[href]")]
            .map(topicKey)
            .filter(Boolean);
          if (!newIds.some((id) => !indexTopics.has(id))) break;
          panel = next;
        }
      }
    }
    if (!completeContent)
      coverageReasons.push(
        classic
          ? "full content index not verified"
          : "modern lessons index not verified",
      );
    const links = panel
      ? [...panel.querySelectorAll("a[href]")].filter(visible)
      : all("a[href]");
    materials.push(
      ...cap([...indexLinks.values()], 10000, "content index cap"),
    );
    // Modern Lessons renders the visible topic tree in a same-origin iframe.
    // Read only its ordinary topic links, not embedded documents or assessments.
    if (owner && /^\/d2l\/le\/lessons\/\d+(?:\/units\/\d+)?\/?$/.test(path)) {
      for (const frame of cap(all("iframe"), 12, "iframe cap")) {
        try {
          const doc = frame.contentDocument;
          if (!doc || doc.location?.origin !== location.origin) continue;
          for (const root of shadowRoots(doc))
            for (const link of root.querySelectorAll("a[href]"))
              if (visible(link)) links.push(link);
        } catch {
          // Cross-origin frames are outside the collector's scope.
        }
      }
    }
    for (const a of cap([...new Set(links)], 10000, "material cap")) {
      const url = safeHref(a),
        name = text(a, 160);
      if (
        !url ||
        !owner ||
        !name ||
        /\b(?:submit|start attempt|take quiz)\b/i.test(name)
      )
        continue;
      const topic = new URL(url).pathname.match(
        /^\/d2l\/le\/(?:content\/(\d+)\/viewContent\/\d+\/View|lessons\/(\d+)\/topics\/\d+)\/?$/i,
      );
      if (topic && (topic[1] || topic[2]) === owner)
        if (!materials.some((m) => m.href === url && m.title === name))
          materials.push({ title: name, href: url });
    }
  }
  if (source === "ChildsMath" && pageKind === "dates") {
    // Expand only the explicitly labelled read-only menu control on an owned
    // temporary tab. A group item's href is a material destination, not a
    // navigation target. Never follow it during collection.
    const controls = () =>
      all(
        'button[aria-expanded],[role="button"][aria-expanded],a[aria-expanded]',
      ).filter(
        (e) =>
          /^(?:Sample (?:Tests|Exams|Midterms)|Course Materials|Lecture Notes|Suggested Problems)$/i.test(
            text(e, 80),
          ) &&
          (!e.href ||
            (new URL(e.href, location.href).pathname === location.pathname &&
              new URL(e.href, location.href).search === location.search)),
      );
    const groupLink = (a) => {
      const href = safeHref(a);
      if (
        !href ||
        !text(a, 160) ||
        /\b(?:start attempt|take quiz|submit|grade report|marks)\b/i.test(
          text(a, 160),
        )
      )
        return false;
      const u = new URL(href);
      return (
        u.pathname.toLowerCase() === path &&
        (u.searchParams.has("get_content") ||
          u.searchParams.has("get_group_content"))
      );
    };
    const groupPanels = new Set();
    const groups = cap(controls(), 4, "sample group cap");
    for (const [index, group] of groups.entries()) {
      const groupId = group.getAttribute("aria-controls");
      if (expandMenu && group.getAttribute("aria-expanded") === "false")
        group.click();
      let verified = false;
      for (let i = 0; i < (expandMenu ? 25 : 1); i++) {
        roots = shadowRoots();
        const current = controls()[index];
        const panel = groupId
          ? all("[id]").find((e) => e.id === groupId)
          : current?.nextElementSibling;
        const ready =
          panel &&
          visible(panel) &&
          panel.getAttribute("aria-busy") !== "true" &&
          !panel.querySelector('[aria-busy="true"],[role="progressbar"]') &&
          [...panel.querySelectorAll("a[href]")].some(groupLink);
        if (current?.getAttribute("aria-expanded") === "true" && ready) {
          groupPanels.add(panel);
          verified = true;
          break;
        }
        if (expandMenu) await new Promise((resolve) => setTimeout(resolve, 80));
      }
      if (!verified)
        coverageReasons.push("sample group resources not verified");
    }
    const materialLabel =
      /^(?:course outline|syllabus|lecture schedule|lecture notes|course materials?|(?:\d+(?:st|nd|rd|th) edition )?suggested problems|how to study|late policy|msaf faq|instructor office hours|ta information page|sample tests)$/i;
    const folder = path.slice(0, path.lastIndexOf("/") + 1);
    for (const a of cap(all("a[href]"), 10000, "course link cap")) {
      const title = text(a, 160),
        href = safeHref(a);
      if (
        !href ||
        !(
          materialLabel.test(title) ||
          /^sample (?:test|exam|midterm)(?:\s+[#\d]+)?$/i.test(title) ||
          ([...groupPanels].some((e) => e.contains?.(a)) && groupLink(a))
        )
      )
        continue;
      const u = new URL(href);
      if (
        u.pathname.toLowerCase() !== folder + "announce.php" ||
        !(
          u.searchParams.has("comp") ||
          u.searchParams.has("get_group_content") ||
          u.searchParams.has("get_content")
        )
      )
        continue;
      materials.push({ title, href });
    }
  }
  // Navigation candidates are visible links only, never generated API routes.
  const navigation = [];
  if (source === "Avenue") {
    const courseId = path.match(/^\/d2l\/home\/(\d+)\/?$/)?.[1];
    const shown = cap(all("a[href]"), 10000, "roster link cap");
    // The normal Assessments menu also contains ordinary navigation anchors
    // when closed. Browser background tabs may not keep the dropdown open.
    // Only accept exact Assignments/Quizzes links for this same course ID;
    // never inspect hidden course data or construct an undocumented route.
    const menuLinks = courseId
      ? roots
          .flatMap((r) => [...r.querySelectorAll("a[href]")])
          .filter((a) => {
            const label = (
              a.getAttribute("aria-label") ||
              a.textContent ||
              ""
            ).trim();
            if (!/^(Assignments|Quizzes)$/i.test(label)) return false;
            try {
              const u = new URL(a.href, location.href);
              return (
                u.origin === location.origin &&
                /^\/d2l\/lms\/(?:dropbox\/(?:user\/folders_list|dropbox)|quizzing\/(?:user\/quizzes_list|quizzing))\.d2l$/i.test(
                  u.pathname,
                ) &&
                u.searchParams.get("ou") === courseId &&
                [...u.searchParams].every(
                  ([k, v]) => /^(ou|isprv)$/.test(k) && /^\d+$/.test(v),
                )
              );
            } catch {
              return false;
            }
          })
      : [];
    for (const a of new Set([...menuLinks, ...shown])) {
      let u;
      try {
        u = new URL(a.href, location.href);
      } catch {
        continue;
      }
      if (u.origin !== location.origin) continue;
      const href = u.pathname + u.search;
      const courseHome = /^\/d2l\/home\/\d+\/?$/.test(u.pathname) && !u.search;
      // Roster cards expose the full course/term in the accessible label.
      const accessible = (a.getAttribute("aria-label") || "").trim();
      const label = (
        courseHome ? accessible || text(a, 300) : text(a, 160) || accessible
      ).slice(0, 300);
      const list =
        /^\/d2l\/(?:le\/content\/\d+\/Home|le\/lessons\/\d+|lms\/dropbox\/(?:user\/folders_list|dropbox)\.d2l|lms\/quizzing\/(?:user\/quizzes_list|quizzing)\.d2l)$/i.test(
          u.pathname,
        ) &&
        [...u.searchParams].every(
          ([k, v]) => /^(ou|isprv)$/.test(k) && /^\d+$/.test(v),
        );
      if ((courseHome || list) && label)
        navigation.push({
          title: label,
          href: u.origin + href,
          courseHome,
          dateList: list && /\/lms\//i.test(u.pathname),
        });
    }
  }
  if (source === "ChildsMath")
    for (const a of cap(all("a[href]"), 10000, "navigation cap")) {
      const u = new URL(a.href, location.href);
      if (u.origin !== location.origin) continue;
      const label = text(a, 160);
      const courseHome =
        /^\/childsa\/forms\/[a-z0-9]+Stuff\/student_admin\.php$/i.test(
          u.pathname,
        ) &&
        new RegExp(
          "^\\s*[A-Z]{2,12}\\s+" +
            numberPattern +
            "(?:/" +
            numberPattern +
            ")?\\s+[FW]\\d{2}\\s*$",
          "i",
        ).test(label) &&
        [...u.searchParams].every(([k, v]) => k === "Term" && /^[01]$/.test(v));
      const info =
        /^\/childsa\/forms\/[a-z0-9]+Stuff\/announce\.php$/i.test(u.pathname) &&
        ((/^Course Information$/i.test(label) && !u.search) ||
          (/^Important Dates$/i.test(label) &&
            [...u.searchParams].every(
              // ChildsMath uses both numeric component IDs and the
              // literal dates selector. Allow only this named listing.
              ([k, v]) =>
                k === "comp" && (/^\d{1,3}$/.test(v) || v === "dates"),
            )));
      if (courseHome || info)
        navigation.push({
          title: label,
          href: u.origin + u.pathname + u.search,
          courseHome,
          dateList: info,
        });
    }
  if (
    source === "Avenue" &&
    document.body &&
    pageKind === "dates" &&
    !datedLines.length &&
    !cards.length &&
    !tables.some((t) => t.rows.length) &&
    !/no (?:assignments|quizzes|items|results|records)(?: (?:to display|found|available))?|nothing to display/i.test(
      text(document.body, 8000),
    )
  )
    coverageReasons.push("empty assessment listing not verified");
  if (all('[aria-busy="true"],[role="progressbar"]').length)
    coverageReasons.push("page still loading");
  return {
    status: "visible",
    pageKind,
    assessmentKind:
      source === "Avenue" && /\/lms\/quizzing\//.test(path)
        ? "quiz"
        : undefined,
    title,
    headings,
    selectedTerm,
    availableTerms,
    tables,
    grid,
    cards,
    datedLines: cap(datedLines, 10000, "date line cap"),
    materials,
    navigation: cap(
      [...new Map(navigation.map((n) => [n.href, n])).values()],
      400,
      "navigation cap",
    ),
    coverageReasons: [...new Set(coverageReasons)],
  };
}
