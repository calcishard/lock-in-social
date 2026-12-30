import { handlePattern, pairKey, peers } from "@/app/server/circle";
import { json, member, owner } from "@/app/server/store";
import { getDb } from "@/db";
import { edges, members } from "@/db/schema";

export async function POST(req: Request) {
  const id = await owner();
  if (!id) return json(null, 401);
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return json(null, 415);
  const old = await member(id);
  if (old) return json({ handle: old.handle });
  const { handle } = (await req.json()) as { handle: unknown };
  if (typeof handle !== "string" || !handlePattern.test(handle))
    return json(
      {
        message: "Choose a username with 3–24 letters, numbers or underscores.",
      },
      400,
    );
  const taken = () =>
    json({ message: "That username is taken. Try another." }, 409);
  if (peers.some((f) => f.handle === handle)) return taken();
  const db = getDb(),
    joined = Date.now();
  try {
    await db.batch([
      db
        .insert(members)
        .values(
          peers.map((f) => ({
            id: "peer:" + f.handle,
            handle: f.handle,
            joined,
          })),
        )
        .onConflictDoNothing(),
      db.insert(members).values({ id, handle, joined }),
      db.insert(edges).values(
        peers.slice(0, 5).map((f, i) => {
          const [a, b] = [handle, f.handle].sort();
          return {
            a,
            b,
            pair: pairKey(a, b),
            sender: f.handle,
            state: i < 3 ? "accepted" : "pending",
            changed: joined,
          };
        }),
      ),
    ]);
    return json({ handle });
  } catch (e) {
    const current = await member(id);
    if (current) return json({ handle: current.handle });
    if (String(e).includes("UNIQUE")) return taken();
    return json(
      { message: "Your profile could not be saved. Please retry." },
      503,
    );
  }
}
