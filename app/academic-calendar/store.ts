import { query } from "@/db/sql";
import {
  calendarSource,
  unavailableCalendar,
  type AcademicTerm,
  type CalendarSnapshot,
} from "./model";
import { parseRegistrar } from "./registrar";

const universityKey = "mcmaster";
const leaseMs = 120_000;
type Row = {
  generation: number;
  revision: number;
  payload: string;
  status: CalendarSnapshot["status"];
  attempted_at: number;
  verified_at: number | null;
};

export async function readCalendar(): Promise<CalendarSnapshot> {
  const row = await query(
    "SELECT * FROM academic_calendars WHERE university=?",
    universityKey,
  ).first<Row>();
  if (!row) return unavailableCalendar;
  const iso = (value: number | null) =>
    value === null ? null : new Date(value).toISOString();
  return {
    terms: JSON.parse(row.payload) as AcademicTerm[],
    revision: row.revision,
    status:
      row.status === "checking" && Date.now() - row.attempted_at >= leaseMs
        ? "failed"
        : row.status,
    attemptedAt: iso(row.attempted_at),
    verifiedAt: iso(row.verified_at),
  };
}

export async function fetchRegistrar(): Promise<string> {
  const response = await fetch(calendarSource, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
    headers: { Accept: "text/html" },
  });
  if (
    !response.ok ||
    !response.headers.get("content-type")?.includes("text/html") ||
    !response.body
  )
    throw Error("Registrar response unavailable");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let html = "",
    size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2_000_000) throw Error("Registrar response too large");
      html += decoder.decode(value, { stream: true });
    }
    return html + decoder.decode();
  } finally {
    await reader.cancel();
  }
}

// No account-specific fetches. Atomically acquire a transferable lease; late
// completions cannot commit once another generation has superseded them.
export async function refreshCalendar(
  fetchHtml = fetchRegistrar,
  now = Date.now(),
) {
  const reserve = await query(
    `INSERT INTO academic_calendars(university,generation,revision,payload,status,attempted_at)
     VALUES(?,1,0,'[]','checking',?)
     ON CONFLICT(university) DO UPDATE SET generation=generation+1,status='checking',attempted_at=excluded.attempted_at
     WHERE academic_calendars.attempted_at<? AND
     (academic_calendars.status='checking' OR academic_calendars.attempted_at<?)
     RETURNING generation,revision,payload`,
    universityKey,
    now,
    now - leaseMs,
    now - 23 * 3600_000,
  ).first<{ generation: number; revision: number; payload: string }>();
  if (!reserve) return { outcome: "not_due" as const };
  try {
    const incoming = parseRegistrar(await fetchHtml());
    const old = JSON.parse(reserve.payload) as AcademicTerm[];
    const byTerm = new Map(old.map((t) => [t.key, t]));
    for (const term of incoming) byTerm.set(term.key, term);
    const payload = JSON.stringify(
      [...byTerm.values()].sort((a, b) => a.key.localeCompare(b.key)),
    );
    const result = await query(
      "UPDATE academic_calendars SET payload=?,revision=?,status='verified',verified_at=? WHERE university=? AND generation=?",
      payload,
      reserve.revision + Number(payload !== reserve.payload),
      Date.now(),
      universityKey,
      reserve.generation,
    ).run();
    return {
      outcome: result.changes ? ("verified" as const) : ("superseded" as const),
    };
  } catch {
    const result = await query(
      "UPDATE academic_calendars SET status='failed' WHERE university=? AND generation=?",
      universityKey,
      reserve.generation,
    ).run();
    return {
      outcome: result.changes ? ("failed" as const) : ("superseded" as const),
    };
  }
}
