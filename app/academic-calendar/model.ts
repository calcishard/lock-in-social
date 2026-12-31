export const university = "McMaster University";
export const calendarSource =
  "https://registrar.mcmaster.ca/dates-and-deadlines/";
export const calendarZone = "America/Toronto";

export type DateRange = { start: string; end: string };
export type AcademicTerm = {
  key: string; // explicit portal term, not derived from personal planning dates
  session: "standard" | "full-term";
  academicYear: string;
  classes: DateRange;
  exams?: DateRange;
  exceptions: (DateRange & { label: string })[];
};
export type CalendarSnapshot = {
  revision: number;
  verifiedAt: string | null;
  attemptedAt: string | null;
  status: "unavailable" | "checking" | "verified" | "failed";
  terms: AcademicTerm[];
};
export const unavailableCalendar: CalendarSnapshot = {
  revision: 0,
  verifiedAt: null,
  attemptedAt: null,
  status: "unavailable",
  terms: [],
};
export function planningDates(term: AcademicTerm) {
  return {
    start: term.classes.start,
    finish: term.exams?.end || term.classes.end,
  };
}
