export const types = [
  "Assignment",
  "Midterm",
  "Final",
  "Test",
  "Class",
  "Note",
  "Syllabus",
  "Material",
  "Requirement",
];
export const isExam = (type: string) =>
  ["Midterm", "Final", "Test"].includes(type);
export const isWork = (t: string) => t === "Assignment" || isExam(t);
export const statuses = (t: string) =>
  t === "Assignment"
    ? ["Not started", "Started", "Completed"]
    : isExam(t)
      ? ["Not started", "Reviewing", "Reviewed", "Completed"]
      : t === "Class"
        ? ["Scheduled", "Attended", "Missed"]
        : t === "Note"
          ? ["To review", "Reviewed"]
          : ["Open", "Completed"];
export type Item = {
  id: string;
  c: number;
  title: string;
  type: string;
  date: string;
  time: string;
  assigned: string;
  releaseOrigin?: "manual" | "portal" | "unknown";
  firstSeen?: string;
  availableSince?: string;
  closingDate?: string;
  closingTime?: string;
  calendarOccurrence?: string;
  schedulePattern?: boolean;
  calendarException?: boolean;
  status: string;
  source: string;
  url: string;
  notes: string;
  minutes: number;
  done: number;
  weight: string;
  prep: string;
  prepMode?: "auto" | "custom";
  group?: string;
  history?: Record<string, number>;
  room?: string;
  end?: string;
  external?: string;
  providerRecordId?: string;
  providerConfidence?: "portal" | "text";
  providerAliases?: string[];
  score?: string;
  checkedAt?: string;
  series?: string;
  sourceKey?: string;
  imported?: boolean;
  ignoredChange?: string;
};
export type Study = {
  mins: number;
  reviewed: boolean;
  notes: string;
  time?: string;
};
export type Data = {
  items: Item[];
  logs: Record<string, Study>;
  times: string[];
  courses: string[];
  autoCourses?: boolean;
  names: string[];
  school: string;
  term: string;
  zone: string;
  goal: number;
  start: string;
  finish: string;
  links: Record<string, string>;
  earned?: Record<string, string>;
  tables?: { last: string; best: number; visits: number };
  rooms?: string[];
  solo?: import("@/app/planner/solo-timer").SoloSession;
  courseIds?: string[];
  semesterId?: string;
  syncConfigVersion?: number;
  companionReplayVersion?: number;
  portalTerm?: string;
  nonTeachingDates?: string[];
  useAcademicCalendar?: boolean;
  academicCalendar?: import("@/app/academic-calendar/integration").AppliedCalendar;
  academicCalendarHeld?: import("@/app/academic-calendar/integration").HeldClass[];
  companionSources?: import("@/app/sync/companion-contract").SourceStates;
  practice?: Question[];
  attempts?: Attempt[];
  sync?: string;
  budget?: number;
  excluded?: number[];
  archivedCourses?: number[];
  trail?: import("@/app/sync/sync-history").RecordLine[];
  conflicts?: import("@/app/sync/sync-history").Conflict[];
  customTimes?: boolean;
  skipIds?: string[];
  blockedCourses?: string[];
  blockedItems?: string[];
  companionReviewed?: string;
  companionDraft?: import("@/app/sync/companion-review").Draft;
  daily?: Record<string, string[]>;
};
export const empty: Data = {
  items: [],
  logs: {},
  times: [],
  courses: [],
  names: [],
  term: "",
  school: "",
  zone: "UTC",
  goal: 60,
  start: "",
  finish: "",
  links: {},
};
export const key = (day: string, c: number) => day + "-" + c;
export function study(data: Data, day: string, c: number): Study {
  return data.logs[key(day, c)] || { mins: 0, reviewed: false, notes: "" };
}
export const sortDates = (a: Item, b: Item) =>
  (a.date + a.time).localeCompare(b.date + b.time);
export function newItem(type: string, c: number, day: string): Item {
  return {
    id: "",
    c,
    type,
    title: "",
    date: type === "Class" ? day : "",
    time: "",
    assigned: day,
    status: statuses(type)[0],
    source: "",
    url: "",
    notes: "",
    minutes: type === "Final" ? 720 : type === "Midterm" ? 480 : 180,
    done: 0,
    weight: "",
    prep: day,
    ...(isExam(type) ? { prepMode: "auto" as const } : {}),
  };
}

export type Question = {
  c: number;
  q: string;
  options: string[];
  correct: number;
  why: string;
  topic?: string;
};
export type Attempt = { day: string; c: number; total: number; right: number };
export function validTermDate(d: string, data: Data) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(d) &&
    Number.isFinite(Date.parse(d)) &&
    new Date(d).toISOString().slice(0, 10) === d &&
    d >= data.start &&
    d <= data.finish
  );
}
