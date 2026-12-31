import { add, days, todayISO, weekStart } from "@/app/dates";
import type { Data } from "@/app/model";
import { original, type Theme } from "@/app/profile/appearance";
import type { Member } from "@/app/server/store";
import { load, secret } from "@/app/server/store";
import { milestones } from "@/app/social/achievements";
import { getDb } from "@/db";
import { edges, members } from "@/db/schema";
import { and, eq } from "drizzle-orm";

export const handlePattern = /^[a-z0-9_]{3,24}$/;
export const pairKey = (x: string, y: string) => [x, y].sort().join(":");
export async function find(handle: string) {
  return getDb().select().from(members).where(eq(members.handle, handle)).get();
}

export async function visibleMember(me: Member, handle: string) {
  if (handle === me.handle) return me;
  const edge = await getDb()
    .select()
    .from(edges)
    .where(
      and(
        eq(edges.pair, pairKey(me.handle, handle)),
        eq(edges.state, "accepted"),
      ),
    )
    .get();
  if (!edge) return null;
  return find(handle);
}
type Peer = {
  handle: string;
  bio: string;
  theme: Theme;
  level: number;
  minutes: number;
  medals: string;
};
export const peers: Peer[] = [
  {
    handle: "lumi_03",
    bio: "headphones on, phone on the other side of the room. trying to finish my first game this term 🎧",
    theme: "Violet",
    level: 32,
    minutes: 107,
    medals:
      "spark recall hour practice ship triple perfect week ten quiz sprint notes fifty steady month hundred",
  },
  {
    handle: "samthecat",
    bio: "the cat is miso. i do the readings, he sits on them.",
    theme: "Ember",
    level: 9,
    minutes: 51,
    medals: "spark hour recall triple ship week ten practice",
  },
  {
    handle: "kai_png",
    bio: "cs + design • currently learning how to draw water",
    theme: "Ocean",
    level: 18,
    minutes: 82,
    medals:
      "spark hour recall ship practice triple perfect ten week quiz sprint notes fifty",
  },
  {
    handle: "mossy",
    bio: "early lectures and a very large iced matcha 🍵",
    theme: "Mint",
    level: 6,
    minutes: 38,
    medals: "spark recall hour ship triple perfect practice",
  },
  {
    handle: "niaframes",
    bio: "film student. ask me what i watched instead of doing my readings.",
    theme: "Sakura",
    level: 23,
    minutes: 94,
    medals:
      "spark hour ship recall practice triple perfect week ten sprint quiz notes steady fifty month",
  },
  {
    handle: "beanloop",
    bio: "piano, physics and one more cup of coffee ☕",
    theme: "Honey",
    level: 44,
    minutes: 125,
    medals:
      "spark hour ship recall triple practice week ten perfect quiz notes sprint fifty steady month hundred quarter",
  },
];
export function peerMinutes(index: number, i: number, start: string) {
  const base = peers[index].minutes;
  const variance =
    ((Math.floor(Date.parse(start) / 604800000) + index * 11 + i * 7) % 21) -
    10;
  return Math.max(0, base + variance + [8, 19, -11, 18, -7, -26, -16][i]);
}

export function perUserProfile(
  person: typeof members.$inferSelect,
  zone: string,
  joined: number,
) {
  const index = peers.findIndex((p) => p.handle === person.handle);
  const f = peers[index];
  if (!f || person.id !== "peer:" + f.handle) return null;
  const day = todayISO(zone);
  const monday = weekStart(day);
  const played = days(monday, day);
  const base = todayISO(zone, new Date(joined));
  const list = f.medals.split(" ");
  const awards = Object.fromEntries(
    list.map((name, i) => [
      name,
      add(base, -Math.floor((list.length - 1 - i) ** 1.6) - index),
    ]),
  );
  const turn = Math.floor(Date.now() / 2700000);
  const live = index === turn % 3 || (index > 2 && (index + turn) % 4 === 0);
  return {
    handle: f.handle,
    bio: "Fictional test account · " + f.bio,
    appearance: {
      theme: f.theme,
      position: 50,
      revision: 1,
      avatar: "art" + index,
      banner: "art" + index,
    },
    level: f.level,
    awards,
    live,
    weekly: Array.from({ length: played + 1 }, (_, i) =>
      peerMinutes(index, i, monday),
    ).reduce((a, b) => a + b, 0),
  };
}

export async function profile(
  person: typeof members.$inferSelect,
  me: typeof members.$inferSelect,
  zone: string,
  ownPlan?: Data,
) {
  const peer = perUserProfile(person, zone, me.joined);
  if (peer) return peer;
  const [data, appearance] = await Promise.all([
    person.id === me.id && ownPlan
      ? ownPlan
      : load(person.id).then((s) => s.data),
    secret("appearance:" + person.id),
  ]);
  const { weekly, level, awards } = milestones(data, todayISO(data.zone));
  return {
    handle: person.handle,
    bio: person.bio,
    appearance: appearance ?? original,
    level,
    awards,
    live: !!person.share && person.live > Date.now(),
    weekly: person.ranked ? weekly : null,
    ...(person.id === me.id
      ? { share: !!person.share, ranked: !!person.ranked }
      : {}),
  };
}
