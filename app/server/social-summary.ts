import { todayISO, weekStart } from "@/app/dates";
import type { Data } from "@/app/model";
import { milestones } from "@/app/social/achievements";
import { query } from "@/db/sql";

export type SocialSummary = {
  zone: string;
  level: number;
  awards: Record<string, string>;
  daily: Record<string, number>;
};

export function summarize(
  data: Data,
  now = new Date(),
  result = milestones(data, todayISO(data.zone, now)),
): SocialSummary {
  const monday = weekStart(todayISO(data.zone, now));
  const daily: Record<string, number> = {};
  for (const [key, log] of Object.entries(data.logs)) {
    const day = key.slice(0, 10);
    if (day >= monday && log.mins > 0)
      daily[day] = Math.min(240, (daily[day] ?? 0) + log.mins);
  }
  return { zone: data.zone, level: result.level, awards: result.awards, daily };
}

export function weeklyMinutes(summary: SocialSummary, now = new Date()) {
  const today = todayISO(summary.zone, now);
  const monday = weekStart(today);
  return Object.entries(summary.daily).reduce(
    (total, [day, minutes]) =>
      total + (day >= monday && day <= today ? minutes : 0),
    0,
  );
}

// The planner revision and payload fence prevents an unsuccessful CAS from
// publishing somebody else's progress. Backfill uses the same fence.
export function summaryWrite(
  owner: string,
  revision: number,
  payload: string,
  summary: SocialSummary,
) {
  return query(
    "INSERT INTO social_summary(owner,revision,payload) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM semester WHERE owner=? AND revision=? AND payload=?) ON CONFLICT(owner) DO UPDATE SET revision=excluded.revision,payload=excluded.payload WHERE social_summary.revision<=excluded.revision",
    owner,
    revision,
    JSON.stringify(summary),
    owner,
    revision,
    payload,
  );
}

export async function backfillSocialSummaries() {
  let cursor = "";
  for (;;) {
    const { results } = await query(
      "SELECT s.owner,s.revision,s.payload FROM semester s LEFT JOIN social_summary m ON m.owner=s.owner WHERE s.owner>? AND (m.owner IS NULL OR m.revision<s.revision) ORDER BY s.owner LIMIT 25",
      cursor,
    ).all<{ owner: string; revision: number; payload: string }>();
    if (!results.length) return;
    for (const row of results) {
      await summaryWrite(
        row.owner,
        row.revision,
        row.payload,
        summarize(JSON.parse(row.payload) as Data),
      ).run();
      cursor = row.owner;
    }
  }
}
