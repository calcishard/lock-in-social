import { query } from "@/db/sql";

// One bounded row per account/action. Atomic increments also work across isolates.
// Reserve this for abuse-prone mutations, not routine revision or presence reads.
export async function allowAction(
  id: string,
  action: "friends" | "feeds",
  maximum: number,
  now = Date.now(),
) {
  const window = Math.floor(now / 60000);
  const value = JSON.stringify({ window, count: 1 });
  const key = "rate-" + action + ":" + id;
  const result = await query(
    `INSERT INTO private_state(id,value) VALUES(?,?)
     ON CONFLICT(id) DO UPDATE SET value=CASE
       WHEN json_extract(private_state.value,'$.window')=? THEN json_set(private_state.value,'$.count',json_extract(private_state.value,'$.count')+1)
       ELSE excluded.value END
     WHERE json_extract(private_state.value,'$.window')<>? OR json_extract(private_state.value,'$.count')<?`,
    key,
    value,
    window,
    window,
    maximum,
  ).run();
  return !!result.changes;
}
