import { readCalendar } from "@/app/academic-calendar/store";
import { owner, json } from "@/app/server/store";
import {
  calendarSource,
  calendarZone,
  unavailableCalendar,
} from "@/app/academic-calendar/model";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  if (!(await owner(req))) return json(null, 401);
  try {
    return json({
      ...(await readCalendar()),
      source: calendarSource,
      zone: calendarZone,
    });
  } catch {
    return json(
      { ...unavailableCalendar, source: calendarSource, zone: calendarZone },
      503,
    );
  }
}
