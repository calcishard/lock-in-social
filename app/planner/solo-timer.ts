import type { Data } from "@/app/model";

export type Active = { day: string; c: number; start: number; elapsed: number };
export type SoloSession = Active & { id: string };
export type SoloAction = "pause" | "resume" | "finish";

export function elapsedAt(a: Active, now: number): number {
  return Math.max(0, a.elapsed + (a.start ? Math.max(0, now - a.start) : 0));
}

// The server supplies time; controlling a stale/already paused session is harmless.
export function transition(
  a: SoloSession,
  action: Exclude<SoloAction, "finish">,
  now: number,
): SoloSession {
  if (action === "pause" && a.start)
    return { ...a, start: 0, elapsed: elapsedAt(a, now) };
  if (action === "resume" && !a.start) return { ...a, start: now };
  return a;
}
export function studyCourseEligible(data: Data, c: unknown): c is number {
  return (
    typeof c === "number" &&
    Number.isInteger(c) &&
    !!data.courses[c] &&
    !data.archivedCourses?.includes(c)
  );
}
export function validSolo(a: SoloSession, data: Data) {
  return (
    typeof a.id === "string" &&
    a.id.length > 0 &&
    a.id.length <= 80 &&
    Number.isSafeInteger(a.c) &&
    a.c >= 0 &&
    a.c < data.courses.length &&
    /^\d{4}-\d{2}-\d{2}$/.test(a.day) &&
    Number.isFinite(Date.parse(a.day)) &&
    Number.isSafeInteger(a.start) &&
    a.start >= 0 &&
    Number.isSafeInteger(a.elapsed) &&
    a.elapsed >= 0
  );
}
