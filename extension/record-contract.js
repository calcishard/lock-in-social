// Shared wire fields. The server also checks course scope, source-specific URLs
// and deadline rules; unknown fields (including client-supplied planner IDs) never travel.
const strings = {
  course: 40,
  title: 160,
  type: 40,
  sourceId: 100,
  date: 10,
  time: 5,
  end: 5,
  assigned: 10,
  availableSince: 10,
  closingDate: 10,
  closingTime: 5,
  room: 100,
  url: 2048,
};
const dates = ["date", "assigned", "availableSince", "closingDate"];
const times = ["time", "end", "closingTime"];

/** @returns {import("../app/sync/imports").CourseRecord} */
export function portalRecord(row) {
  if (!row || typeof row !== "object") throw Error("Invalid row");
  const clean = {};
  for (const [key, length] of Object.entries(strings)) {
    const value = row[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || value.length > length)
      throw Error("Invalid record field: " + key);
    if (
      value &&
      dates.includes(key) &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(Date.parse(value)) ||
        new Date(value).toISOString().slice(0, 10) !== value)
    )
      throw Error("Invalid record date: " + key);
    if (
      value &&
      times.includes(key) &&
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)
    )
      throw Error("Invalid record time: " + key);
    clean[key] = value;
  }
  for (const key of ["available", "schedulePattern"]) {
    if (row[key] === undefined) continue;
    if (typeof row[key] !== "boolean")
      throw Error("Invalid record flag: " + key);
    clean[key] = row[key];
  }
  if (row.identityConfidence === "text" || row.identityConfidence === "portal")
    clean.identityConfidence = row.identityConfidence;
  if (clean.closingTime && !clean.closingDate)
    throw Error("Closing time has no date");
  return clean;
}

// Equal identities with distinct titles/dates must not collapse at either end
// of the wire. Missing clocks and empty strings are equivalent.
export function observationKey(row) {
  return JSON.stringify([
    String(row.title || "").trim(),
    row.date || "",
    row.time || "",
    row.end || "",
  ]);
}

// A repeated observation may carry only dates or only release metadata. Do
// not discard an earlier, explicit observation when a later listing omits it.
export function observedMetadata(previous, current) {
  const availableSince = [previous?.availableSince, current.availableSince]
    .filter(Boolean)
    .sort()[0];
  const closingDate = current.closingDate || previous?.closingDate;
  const closingTime =
    current.closingTime ||
    (closingDate === previous?.closingDate ? previous?.closingTime : undefined);
  return {
    ...(previous?.available || current.available ? { available: true } : {}),
    ...(availableSince ? { availableSince } : {}),
    ...(previous?.assigned && !current.assigned
      ? { assigned: previous.assigned }
      : {}),
    ...(closingDate ? { closingDate, closingTime } : {}),
    ...(previous?.schedulePattern || current.schedulePattern
      ? { schedulePattern: true }
      : {}),
  };
}
