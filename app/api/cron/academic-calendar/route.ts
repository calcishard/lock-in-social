import { timingSafeEqual } from "node:crypto";
import { refreshCalendar } from "@/app/academic-calendar/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const received = Buffer.from(req.headers.get("authorization") || "");
  const expected = Buffer.from("Bearer " + (secret || ""));
  if (
    !secret ||
    received.length !== expected.length ||
    !timingSafeEqual(received, expected)
  )
    return Response.json({ message: "Unauthorized" }, { status: 401 });
  const result = await refreshCalendar();
  return Response.json(result, {
    status: result.outcome === "failed" ? 503 : 200,
  });
}
