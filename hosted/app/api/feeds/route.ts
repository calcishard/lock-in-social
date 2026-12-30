import {
  active,
  describe,
  disconnect,
  refresh,
  refreshAll,
} from "@/app/server/feeds";
import { json, owner } from "@/app/server/store";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const id = await owner(req);
  return id ? json(describe(await active(id))) : json(null, 401);
}

export async function POST(req: Request) {
  const id = await owner(req);
  if (!id || !req.headers.get("content-type")?.startsWith("application/json"))
    return json(null, 403);
  const { source, action, url } = (await req.json()) as {
    source: import("@/app/server/feeds").Feed;
    action: string;
    url?: string;
  };
  if (action === "refreshAll") return json(await refreshAll(id));
  if (!["Avenue", "Mosaic"].includes(source)) return json(null, 400);
  try {
    if (action === "remove") return json(await disconnect(id, source));
    const result = await refresh(id, source, url, true);
    if (!result) throw Error();
    return json({ result, links: describe(await active(id)) });
  } catch {
    return json(
      {
        message:
          "Could not open a calendar. Check the subscription link or import a calendar file instead.",
      },
      400,
    );
  }
}
