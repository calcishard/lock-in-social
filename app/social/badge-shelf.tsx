import { duration, fmt } from "@/app/dates";
import { type Data } from "@/app/model";
import { medals, milestones, rarity } from "@/app/social/achievements";
import type { Earned } from "@/app/social/use-friends";
import {
  BookOpen,
  Clock3,
  Crown,
  Flame,
  Medal,
  Moon,
  Orbit,
  Send,
  Target,
  Users,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

const emblems = {
  users: Users,
  bolt: Zap,
  clock: Clock3,
  flame: Flame,
  send: Send,
  book: BookOpen,
  moon: Moon,
  crown: Crown,
  orbit: Orbit,
  target: Target,
};
type Badge = (typeof medals)[number];
function Jewel({ badge, locked = false }: { badge: Badge; locked?: boolean }) {
  const Icon = emblems[badge[6]];
  return (
    <span
      className={"jewel rarity" + badge[5] + (locked ? " locked" : "")}
      aria-hidden="true"
    >
      <span>
        <Icon size={27} strokeWidth={2.2} />
      </span>
      <b>{"✦".repeat(badge[5] + 1)}</b>
    </span>
  );
}

export function BadgeShelf({
  awards,
  data,
  today,
  open,
  full = false,
  friend = false,
}: {
  awards: Earned;
  data?: Data;
  today?: string;
  open?: () => void;
  full?: boolean;
  friend?: boolean;
}) {
  const [selected, pick] = useState<Badge | null>(null);
  const earned = medals
    .filter(([id]) => awards[id])
    .sort((a, b) => awards[b[0]].localeCompare(awards[a[0]]) || b[5] - a[5]);
  const progress =
    full && data && today ? milestones(data, today).metrics : null;
  return (
    <section className="card badgeShelf">
      <header>
        <h2>
          <Medal size={21} /> {full ? "Medal collection" : "Achievements"}{" "}
          <small>
            {earned.length} / {medals.length}
          </small>
        </h2>
        {open && (
          <button className="text" onClick={open}>
            View all
          </button>
        )}
      </header>
      {!earned.length && !full && (
        <div className="noMedal">
          {!friend && <Jewel badge={medals[0]} locked />}
          <p>
            {friend
              ? "No medals earned yet."
              : "Log 5 minutes to unlock First spark."}
          </p>
        </div>
      )}
      {full && (
        <p>
          Tap a medal for its requirements. Only earned medals appear on your
          profile.
        </p>
      )}
      {full && (
        <div className="badgeGrid">
          {medals.map((m) => (
            <button
              key={m[0]}
              className={"badgeCard " + (awards[m[0]] ? "earned" : "")}
              onClick={() => pick(m)}
            >
              <Jewel badge={m} locked={!awards[m[0]]} />
              <strong>{m[1]}</strong>
              <small>
                {awards[m[0]] ? "Earned · " + fmt(awards[m[0]]) : rarity[m[5]]}
              </small>
              {!awards[m[0]] && progress && (
                <progress max={m[4]} value={Math.min(m[4], progress[m[3]])} />
              )}
            </button>
          ))}
        </div>
      )}
      {!full && !!earned.length && (
        <div className="badgeLine">
          {earned.map((m) => (
            <button
              key={m[0]}
              aria-label={m[1]}
              title={m[1]}
              onClick={() => pick(m)}
            >
              <Jewel badge={m} />
            </button>
          ))}
        </div>
      )}
      {selected && (
        <MedalDetail
          badge={selected}
          date={awards[selected[0]]}
          value={progress?.[selected[3]]}
          close={() => pick(null)}
        />
      )}
    </section>
  );
}
function MedalDetail({
  badge,
  date,
  value,
  close,
}: {
  badge: Badge;
  date?: string;
  value?: number;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const format = (n: number) =>
    ["minutes", "bestDay"].includes(badge[3]) ? duration(n) : String(n);
  return (
    <dialog
      className="medalDetail"
      ref={ref}
      onClose={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="inside">
        <button className="icon" aria-label="Close medal" onClick={close}>
          <X />
        </button>
        <Jewel badge={badge} locked={!date} />
        <h2>{badge[1]}</h2>
        <small>{rarity[badge[5]]}</small>
        <p>{badge[2]}</p>
        <strong>
          {date
            ? "Earned " +
              fmt(date, { month: "long", day: "numeric", year: "numeric" })
            : format(value || 0) + " / " + format(badge[4])}
        </strong>
      </div>
    </dialog>
  );
}
