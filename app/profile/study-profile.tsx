import { PrivateImage } from "@/app/profile/private-image";
import { duration } from "@/app/dates";
import { study, type Data } from "@/app/model";
import { photoURL, type Appearance } from "@/app/profile/appearance";
import { tierFor, tiers } from "@/app/profile/streak";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock3,
  Flame,
  Pencil,
  Star,
} from "lucide-react";

export function Streak({
  days,
  compact = false,
}: {
  days: number;
  compact?: boolean;
}) {
  const { current, next } = tierFor(days);
  const tip =
    (days ? current.name + " flame" : "Start with a study session or a class") +
    (next
      ? " · " + next.name + " at " + next.days + " days"
      : " · Highest tier");
  return (
    <span className="streakValue" style={{ color: current.color }} title={tip}>
      <Flame
        size={compact ? 21 : 28}
        strokeWidth={1.75}
        fill={days ? "currentColor" : "none"}
        aria-hidden="true"
      />
      {days}
      {compact ? " day streak" : ""}
    </span>
  );
}

export function StreakScale({ days }: { days: number }) {
  const { current, next } = tierFor(days);
  return (
    <div className="streakScale">
      <p>
        {!days
          ? "Log study time or attend a class to light your flame."
          : next
            ? next.days -
              days +
              " more " +
              (next.days - days === 1 ? "day" : "days") +
              " to the " +
              next.name.toLowerCase() +
              " flame."
            : "You’ve reached the gold flame."}
      </p>
      <div>
        {tiers.slice(1).map((t) => (
          <span
            key={t.days}
            style={{ color: t.color }}
            className={current === t ? "attained" : ""}
            title={t.name + " flame"}
          >
            <Flame size={19} fill="currentColor" />
            {t.days}d
            {t === current && <Check size={15} aria-label="Current tier" />}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Profile({
  xp,
  streak,
  handle,
  appearance,
  cover,
  toggleCover,
  edit,
  today,
  data,
  go,
}: {
  xp: number;
  streak: number;
  today: string;
  data: Data;
  handle: string;
  appearance: Appearance;
  cover: boolean;
  toggleCover: () => void;
  edit: () => void;
  go: Navigate;
}) {
  const { courses } = data;
  const level = 1 + Math.floor(xp / 100);
  const logs = courses.map((_, c) => study(data, today, c));
  const minutes = logs.reduce((sum, l) => sum + l.mins, 0);
  const done = logs.filter((l) => l.mins >= data.goal).length;
  return (
    <section
      className={"playerPanel" + (cover ? "" : " folded")}
      aria-label="Study profile"
    >
      {cover && (
        <div
          className="campusCover"
          style={{
            backgroundImage: appearance.banner
              ? 'url("' + photoURL(appearance, "banner") + '")'
              : undefined,
            backgroundPositionY: appearance.position + "%",
          }}
        >
          <button className="editProfile" onClick={edit}>
            <Pencil size={14} />
            Edit profile
          </button>
        </div>
      )}
      <div className="identity">
        <PrivateImage
          width={96}
          height={96}
          src={photoURL(appearance, "avatar")}
          alt=""
        />
        <div className="idName">
          <strong>@{handle}</strong>
          {!cover && (
            <button
              onClick={edit}
              aria-label="Edit profile"
              className="foldEdit"
            >
              <Pencil size={15} />
            </button>
          )}
          <small>
            {data.school && (
              <>
                {data.school} <i />
              </>
            )}{" "}
            {data.term}
          </small>
        </div>
        <button
          className="levelPanel"
          onClick={() => go("progress")}
          aria-label={
            "Level " +
            level +
            ", " +
            (100 - (xp % 100)) +
            " XP until next level. View progress"
          }
        >
          <div>
            <span>
              Level {level}
              <b>{xp % 100} / 100 XP</b>
            </span>
            <div className="meter">
              <div style={{ width: (xp % 100) + "%" }} />
            </div>
          </div>
          <span className="hex">
            <svg viewBox="0 0 48 52" aria-hidden="true">
              <path
                d="M20 3q4-2 8 0l14 8q4 2 4 7v16q0 5-4 7l-14 8q-4 2-8 0L6 41q-4-2-4-7V18q0-5 4-7Z"
                fill="var(--panel)"
                stroke="currentColor"
                strokeWidth="2.6"
              />
            </svg>
            <b>{level}</b>
          </span>
        </button>
        <button
          className="foldBtn"
          onClick={toggleCover}
          aria-expanded={cover}
          aria-label={cover ? "Hide cover" : "Show cover"}
        >
          {cover ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>
      </div>
      <div className="scoreRow">
        <div className="scores">
          <button
            onClick={() => go("progress")}
            aria-label={streak + " day streak. View streak tiers"}
          >
            <small>Day streak</small>
            <Streak days={streak} />
          </button>
          <button onClick={() => go("daily")}>
            <small>Studied today</small>
            <span>
              <Clock3 />
              {duration(minutes)}
            </span>
          </button>
          <button onClick={() => go("daily")}>
            <small>Sessions</small>
            <span>
              <CheckCircle2 />
              {done}
              <em>/{courses.length}</em>
            </span>
          </button>
          <button onClick={() => go("progress")}>
            <small>Total XP</small>
            <span>
              <Star fill="currentColor" />
              {xp.toLocaleString("en-CA")}
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}

import type { Navigate } from "@/app/shell/navigation";
