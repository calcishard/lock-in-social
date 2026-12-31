import type { AcademicTerm } from "./model";
import { planningDates } from "./model";

// Prefer the ongoing standard term, otherwise the next verified term. Do not
// select the full summer session as a default for session-specific students.
export function suggestedTerm(terms: AcademicTerm[], today: string) {
  return terms
    .filter((t) => planningDates(t).finish >= today)
    .sort((a, b) => a.classes.start.localeCompare(b.classes.start))[0];
}
