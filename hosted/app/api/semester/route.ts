import { type Data } from "@/app/model";
import { locKey } from "@/app/planner/location";
import { valid } from "@/app/planner/validation";
import { send } from "@/app/server/push";
import { json, load, loadPlanner, owner, write } from "@/app/server/store";
import { medals } from "@/app/social/achievements";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const id = await owner(req);
  return id ? json(await loadPlanner(id)) : json(null, 401);
}

export async function PUT(req: Request) {
  const id = await owner(req);
  if (!id) return json(null, 401);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return json(null, 415);
  const { data, revision } = (await req.json()) as {
    data: Data;
    revision: number;
  };
  if (
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    !Array.isArray(data?.items) ||
    !data.logs ||
    !data.times
  )
    return json(null, 400);
  if (!valid(data)) return json(null, 400);
  const old = await load(id);
  if (old.revision !== revision) return json(null, 409);
  const byId = new Map(old.data.items.map((i) => [i.id, i]));
  for (const i of data.items) {
    if (i.type === "Class") {
      const saved = byId.get(i.id);
      if (
        i.status === "Attended" &&
        (!saved ||
          saved.status !== "Attended" ||
          locKey(saved) !== locKey(i) ||
          saved.date !== i.date ||
          saved.time !== i.time ||
          saved.end !== i.end)
      )
        return json(null, 403);
      i.checkedAt = saved?.checkedAt;
    }
  }
  const result = await write(old, data);
  if (result) {
    const names = medals
      .filter(([key]) => data.earned?.[key] && !old.data.earned?.[key])
      .map((m) => m[1]);
    if (names.length)
      await send(id, "Medal earned · " + names.join(" · ")).catch(() => {});
  }
  return result ? json(result) : json(null, 409);
}
