import { empty, type Data } from "@/app/model";

export const monday = "2027-01-04";
export function semester(): Data {
  return {
    ...structuredClone(empty),
    courses: ["CS 101", "CS 202"],
    names: ["", ""],
    times: ["09:00", "10:30"],
    term: "Winter",
    start: monday,
    finish: "2027-04-30",
    zone: "America/Toronto",
  };
}
