"use client";
import { useState } from "react";
import {
  Pencil,
  ChevronDown,
  ChevronUp,
  Flame,
  Star,
  CheckCircle2,
  Clock3,
  Check,
} from "lucide-react";
import { study, stats, fmt, duration, add, type Data } from "./model";
import { photoURL, type Appearance } from "./appearance";
import { tierFor, tiers } from "./streak";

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

function WeekLine({
  today,
  data,
  open,
}: {
  today: string;
  data: Data;
  open: (day: string) => void;
}) {
  const { courses } = data;
  const dates = Array.from({ length: 7 }, (_, i) => add(today, i - 6));
  const mins = dates.map((d) =>
    courses.reduce((sum, _, i) => sum + study(data, d, i).mins, 0),
  );
  const high = Math.max(60, ...mins);
  const [hover, inspect] = useState<number | null>(null);
  const points = mins.map((m, i) => [i * 50, 34 - (28 * m) / high]);
  const path = points.map((p) => p.join(",")).join(" ");
  return (
    <div className="weekLine">
      <div>
        <span>{hover === null ? "Last 7 days" : fmt(dates[hover])}</span>
        <b>
          {duration(
            hover === null ? mins.reduce((a, b) => a + b, 0) : mins[hover],
          )}
        </b>
      </div>
      <div className="graph">
        <svg viewBox="0 0 300 40" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="areaFill" x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".3" />
              <stop offset="100%" stopColor="currentColor" stopOpacity=".01" />
            </linearGradient>
          </defs>
          <path
            d="M0 6H300M0 20H300M0 34H300"
            fill="none"
            stroke="#ffffff15"
            strokeDasharray="3 4"
          />
          <polygon points={"0,40 " + path + " 300,40"} fill="url(#areaFill)" />
          <polyline
            points={path}
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinejoin="round"
            fill="none"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {dates.map((d, i) => (
          <button
            key={d}
            type="button"
            title={fmt(d) + " · " + duration(mins[i])}
            aria-label={
              "Open planner for " +
              fmt(d) +
              ", " +
              duration(mins[i]) +
              " studied"
            }
            onMouseEnter={() => inspect(i)}
            onMouseLeave={() => inspect(null)}
            onFocus={() => inspect(i)}
            onBlur={() => inspect(null)}
            onClick={() => open(d)}
          >
            <i style={{ top: points[i][1] + "px" }} />
            {fmt(d, { weekday: "short" })}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Profile({
  handle,
  appearance,
  cover,
  toggleCover,
  edit,
  today,
  data,
  go,
  day,
}: {
  today: string;
  data: Data;
  handle: string;
  appearance: Appearance;
  cover: boolean;
  toggleCover: () => void;
  edit: () => void;
  go: (p: number) => void;
  day: (d: string) => void;
}) {
  const { courses } = data;
  const { xp, streak } = stats(data, today);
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
        <img
          src={photoURL(appearance, "avatar")}
          alt=""
          width="96"
          height="96"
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
          onClick={() => go(3)}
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
            onClick={() => go(3)}
            aria-label={streak + " day streak. View streak tiers"}
          >
            <small>Day streak</small>
            <Streak days={streak} />
          </button>
          <button onClick={() => go(1)}>
            <small>Studied today</small>
            <span>
              <Clock3 />
              {duration(minutes)}
            </span>
          </button>
          <button onClick={() => go(1)}>
            <small>Sessions</small>
            <span>
              <CheckCircle2 />
              {done}
              <em>/{courses.length}</em>
            </span>
          </button>
          <button onClick={() => go(3)}>
            <small>Total XP</small>
            <span>
              <Star fill="currentColor" />
              {xp.toLocaleString("en-CA")}
            </span>
          </button>
        </div>
        <WeekLine
          today={today}
          data={data}
          open={(d) => {
            go(1);
            day(d);
          }}
        />
      </div>
    </section>
  );
}
