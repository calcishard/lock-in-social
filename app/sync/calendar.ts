import { excludedCourse } from "./exclusions";
import { localTime, todayISO } from "@/app/dates";
import { newItem, type Data, type Item } from "@/app/model";
import { findCourse, classify } from "./imports";
import { merge } from "./merge";

type Cancellation = {
  uid: string;
  occurrence?: string;
  course?: number;
  single?: boolean;
};
export type CalendarResult = { items: Item[]; cancellations: Cancellation[] };
const cancelled = (
  component: InstanceType<typeof import("ical.js").default.Component>,
) =>
  String(component.getFirstPropertyValue("status")).toUpperCase() ===
  "CANCELLED";

export async function parseCalendarResult(
  text: string,
  source: string,
  c: number,
  data: Data,
): Promise<CalendarResult> {
  const { default: ICAL } = await import("ical.js");
  const root = new ICAL.Component(ICAL.parse(text));
  const today = todayISO(data.zone);
  const items: Item[] = [],
    cancellations: Cancellation[] = [];
  const groups = new Map<string, InstanceType<typeof ICAL.Component>[]>();
  const registered: string[] = [];
  // VTIMEZONE definitions are scoped to this file, not subsequent imports.
  for (const component of root.getAllSubcomponents("vtimezone")) {
    const zone = new ICAL.Timezone(component);
    if (zone.tzid && !ICAL.TimezoneService.has(zone.tzid)) {
      ICAL.TimezoneService.register(zone);
      registered.push(zone.tzid);
    }
  }
  try {
    for (const component of root.getAllSubcomponents("vevent")) {
      const uid = String(component.getFirstPropertyValue("uid") || "");
      if (!uid) throw Error("Calendar event has no UID.");
      groups.set(uid, [...(groups.get(uid) || []), component]);
    }

    // IANA timezones are not automatically registered by ical.js. Convert wall
    // time using Intl (including the offset in force on the occurrence date).
    function format(t: InstanceType<typeof ICAL.Time>, tzid?: string) {
      const wall = t.toString();
      if (t.isDate) return { date: wall.slice(0, 10), time: "" };
      if (t.zone?.tzid === "UTC" || t.zone?.component) {
        const instant = t.toJSDate();
        return {
          date: todayISO(data.zone, instant),
          time: localTime(data.zone, instant),
        };
      }
      if (!tzid || tzid === data.zone || tzid === "floating")
        return { date: wall.slice(0, 10), time: wall.slice(11, 16) };
      const formatter = new Intl.DateTimeFormat("en-CA", {
        timeZone: tzid,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      });
      const target = Date.parse(wall.slice(0, 19) + "Z");
      let instant = target;
      for (let n = 0; n < 4; n++) {
        const p = Object.fromEntries(
          formatter
            .formatToParts(new Date(instant))
            .map((x) => [x.type, x.value]),
        );
        const actual = Date.parse(
          p.year +
            "-" +
            p.month +
            "-" +
            p.day +
            "T" +
            p.hour +
            ":" +
            p.minute +
            ":" +
            p.second +
            "Z",
        );
        if (actual === target)
          return {
            date: todayISO(data.zone, new Date(instant)),
            time: localTime(data.zone, new Date(instant)),
          };
        instant += target - actual;
      }
      throw Error("Calendar contains an ambiguous or invalid local time.");
    }
    const tz = (component: InstanceType<typeof ICAL.Component>, prop: string) =>
      String(component.getFirstProperty(prop)?.getParameter("tzid") || "");
    const occurrence = (t: InstanceType<typeof ICAL.Time>, zone: string) => {
      const p = format(t, zone);
      return p.date + (p.time ? "T" + p.time : "");
    };
    let iterations = 0;
    for (const [uid, components] of groups) {
      const masters = components.filter((x) => !x.hasProperty("recurrence-id"));
      if (masters.length > 1)
        throw Error("Calendar has conflicting masters for one UID.");
      const master = masters[0];
      const owner = (component: InstanceType<typeof ICAL.Component>) => {
        const title = String(
          component.getFirstPropertyValue("summary") ||
            master?.getFirstPropertyValue("summary") ||
            "",
        );
        const description = String(
          component.getFirstPropertyValue("description") || "",
        ).slice(0, 320);
        const course = findCourse(
          title,
          data.courses,
          findCourse(description, data.courses, c),
        );
        return course >= 0 ? course : undefined;
      };
      if (master && cancelled(master)) {
        cancellations.push({ uid, course: owner(master) });
        continue;
      }
      const baseZone = master ? tz(master, "dtstart") : "";
      const recurring =
        !!master &&
        (master.hasProperty("rrule") ||
          master.hasProperty("rdate") ||
          components.some((x) => x.hasProperty("recurrence-id")));
      const exceptions = new Map<string, InstanceType<typeof ICAL.Component>>();
      for (const component of components.filter((x) =>
        x.hasProperty("recurrence-id"),
      )) {
        const at = component.getFirstPropertyValue(
          "recurrence-id",
        ) as InstanceType<typeof ICAL.Time>;
        const key = occurrence(at, tz(component, "recurrence-id") || baseZone);
        if (exceptions.has(key))
          throw Error("Calendar has conflicting occurrence exceptions.");
        exceptions.set(key, component);
        if (cancelled(component))
          cancellations.push({
            uid,
            occurrence: key,
            course: owner(component),
          });
      }
      // Do not allow ICAL.Event's automatic parent exception association;
      // only this UID's explicitly keyed exceptions may override the series.
      const seen = new Set<string>();
      function emit(
        component: InstanceType<typeof ICAL.Component>,
        start: InstanceType<typeof ICAL.Time>,
        endAt: InstanceType<typeof ICAL.Time>,
        key: string,
      ) {
        if (cancelled(component) || seen.has(key)) return;
        seen.add(key);
        const ev = new ICAL.Event(component, { exceptions: [] });
        const title =
          ev.summary ||
          (master
            ? String(master.getFirstPropertyValue("summary") || "")
            : "") ||
          "Event";
        const which = findCourse(
          title,
          data.courses,
          findCourse((ev.description || "").slice(0, 320), data.courses, c),
        );
        if (which < 0) return;
        if (
          c === -2 &&
          source !== "Mosaic" &&
          !/due|deadline|assignment|quiz|exam|midterm|test|submit/i.test(title)
        )
          return;
        const asClass =
          ["Mosaic", "Timetable"].includes(source) &&
          !/\b(exam|test|midterm|quiz|assignment|due)\b/i.test(title);
        const { date, time } = format(
          start,
          tz(component, "dtstart") || baseZone,
        );
        const end = format(
          endAt,
          tz(component, "dtend") || tz(component, "dtstart") || baseZone,
        ).time;
        if (date < data.start || date > data.finish) {
          // A moved exception is proof that its original in-term slot no
          // longer exists, even if the new date is outside the import range.
          if (
            component.hasProperty("recurrence-id") &&
            key.slice(0, 10) >= data.start &&
            key.slice(0, 10) <= data.finish
          )
            cancellations.push({ uid, occurrence: key, course: which });
          else if (component === master && !recurring)
            cancellations.push({ uid, course: which, single: true });
          return;
        }
        if (asClass && (!time || !end || end <= time)) return;
        const type = asClass ? "Class" : classify(title, true);
        items.push({
          ...newItem(type, which, today),
          id: crypto.randomUUID(),
          title,
          type,
          source,
          date,
          time,
          end,
          assigned: "",
          releaseOrigin: "unknown",
          room: ev.location || "",
          group: uid,
          calendarOccurrence: key,
          external:
            source +
            "|ics|" +
            encodeURIComponent(uid) +
            "|" +
            (recurring || !master ? key : "single"),
          url: String(component.getFirstPropertyValue("url") || "").replace(
            /^(?!https?:\/\/).*/i,
            "",
          ),
          notes: (ev.description || "").slice(0, 500),
        });
        if (items.length > 10000)
          throw Error(
            "Calendar exceeds 10,000 matching occurrences. Narrow the term.",
          );
      }
      if (master) {
        const ev = new ICAL.Event(master, { exceptions: [] });
        const excluded = new Set<string>();
        for (const prop of master.getAllProperties("exdate"))
          for (const value of prop.getValues()) {
            const key = occurrence(
              value as InstanceType<typeof ICAL.Time>,
              String(prop.getParameter("tzid") || baseZone),
            );
            excluded.add(key);
            cancellations.push({ uid, occurrence: key, course: owner(master) });
          }
        const iter = ev.iterator();
        for (;;) {
          if (++iterations > 100000)
            throw Error(
              "Calendar recurrence expansion limit reached; no changes saved.",
            );
          const at = iter.next();
          if (!at) break;
          const key = occurrence(at, baseZone);
          if (recurring && key.slice(0, 10) > data.finish) break;
          if (excluded.has(key)) {
            seen.add(key);
            continue;
          }
          const exception = exceptions.get(key);
          if (exception) {
            if (!cancelled(exception)) {
              const e = new ICAL.Event(exception, { exceptions: [] });
              emit(exception, e.startDate, e.endDate, key);
            }
          } else {
            const end = at.clone();
            end.addDuration(ev.duration);
            emit(master, at, end, key);
          }
        }
      }
      // A moved occurrence can enter the selected term from outside its
      // original date range; standalone exceptions are also valid.
      for (const [key, component] of exceptions)
        if (!cancelled(component) && !seen.has(key)) {
          const ev = new ICAL.Event(component, { exceptions: [] });
          emit(component, ev.startDate, ev.endDate, key);
        }
    }
    return { items, cancellations };
  } finally {
    for (const name of registered) ICAL.TimezoneService.remove(name);
  }
}

export async function parseCalendar(
  text: string,
  source: string,
  c: number,
  data: Data,
) {
  return (await parseCalendarResult(text, source, c, data)).items;
}

// Missing events are not cancellations. Only an explicit matching cancellation
// can remove an uncompleted future imported meeting. Preserve historical logs.
export function reconcileCalendar(
  data: Data,
  result: CalendarResult,
  source: string,
  today: string,
  force = false,
) {
  const included = (i: Item) =>
    !data.excluded?.includes(i.c) &&
    !data.archivedCourses?.includes(i.c) &&
    !!data.courses[i.c] &&
    !excludedCourse(data, data.courses[i.c]);
  const removed = new Set(
    data.items
      .filter(
        (i) =>
          i.source === source &&
          included(i) &&
          i.imported &&
          i.date >= today &&
          ![
            "Attended",
            "Completed",
            "Reviewed",
            "Started",
            "Reviewing",
          ].includes(i.status) &&
          result.cancellations.some(
            (x) =>
              x.uid === i.group &&
              (x.course === undefined || x.course === i.c) &&
              (!x.single ||
                (x.course === i.c &&
                  i.external ===
                    source +
                      "|ics|" +
                      encodeURIComponent(x.uid) +
                      "|single")) &&
              (!x.occurrence ||
                x.occurrence === i.calendarOccurrence ||
                (!i.calendarOccurrence &&
                  x.occurrence.slice(0, 10) === i.date)),
          ),
      )
      .map((i) => i.id),
  );
  const base = removed.size
    ? {
        ...data,
        items: data.items.filter((i) => !removed.has(i.id)),
        conflicts: data.conflicts?.filter((x) => !removed.has(x.oldId)),
      }
    : data;
  const merged = merge(base, result.items.filter(included), force);
  return {
    ...merged,
    changed: merged.changed || removed.size > 0,
    cancelled: removed.size,
  };
}
