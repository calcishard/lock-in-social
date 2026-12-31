import { boundedJson } from "@/app/server/request-json";
import { localTime, todayISO } from "@/app/dates";
import { attendanceEligible } from "@/app/planner/location";
import { json, keep, load, owner, secret, write } from "@/app/server/store";

export const dynamic = "force-dynamic";
// This is a personal log. The browser checks proximity. No current coordinates are submitted.
export async function POST(req: Request) {
  const id = await owner(req);
  if (!id || !req.headers.get("content-type")?.startsWith("application/json"))
    return json(null, 403);
  const parsed = await boundedJson(req, 16384);
  if (!parsed.ok) return json(null, parsed.status);
  if (
    !parsed.value ||
    typeof parsed.value !== "object" ||
    Array.isArray(parsed.value)
  )
    return json(null, 400);
  const { action, item, room, matched } = parsed.value as {
    action: string;
    item?: string;
    room?: string;
    matched?: boolean;
  };
  if (action === "forget") {
    const k = "rooms:" + id,
      rooms = (await secret(k)) || {};
    if (room) delete rooms[room];
    await keep(k, room ? rooms : {});
    return json({ message: "Location removed." });
  }
  const snapshot = await load(id);
  const { data } = snapshot;
  const i = data.items.find((i) => i.id === item && i.type === "Class");
  if (
    action !== "attend" ||
    matched !== true ||
    !i ||
    !attendanceEligible(data, i, todayISO(data.zone), localTime(data.zone))
  )
    return json({ message: "Check in during class on your device." }, 400);
  if (i.status === "Attended") return json({ message: "Already checked in." });
  i.status = "Attended";
  i.checkedAt = new Date().toISOString();
  return (await write(snapshot, data))
    ? json({ message: "Checked in · +15 XP" })
    : json({ message: "Schedule changed. Please try again." }, 409);
}
