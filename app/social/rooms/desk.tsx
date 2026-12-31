import { PrivateImage } from "@/app/profile/private-image";
import { palettes, photoURL, type Appearance } from "@/app/profile/appearance";
import { clockText, type Chair } from "@/app/social/rooms/room-model";
import { memo, type CSSProperties } from "react";

function Plant() {
  return (
    <svg viewBox="0 0 100 100" className="deskPlant" aria-hidden="true">
      <circle cx="51" cy="54" r="37" fill="#241625" opacity=".44" />
      <circle
        cx="49"
        cy="49"
        r="34"
        fill="#cd8b64"
        stroke="#ffc886"
        strokeWidth="3"
      />
      <circle cx="49" cy="49" r="29" fill="#57362e" />
      {Array.from({ length: 15 }, (_, i) => (
        <g
          key={i}
          transform={
            "translate(49 49) rotate(" +
            i * 137.5 +
            ") scale(" +
            (1 - i * 0.046) +
            ")"
          }
        >
          <path
            d="M0 3 Q-24 -18 0 -48 Q23 -16 0 3"
            fill={["#529471", "#4f8164", "#62ad77"][i % 3]}
            stroke="#274939"
            strokeWidth="2"
          />
          <path
            d="M0 0 Q-21 -18 0 -46 Q-4 -21 0 0"
            fill={["#85bf77", "#9bce80", "#73c797"][i % 3]}
          />
        </g>
      ))}
    </svg>
  );
}
export const Desktop = memo(function Desktop() {
  return (
    <div className="tableSurface" aria-hidden="true">
      <svg
        className="oakGrain"
        viewBox="0 0 600 270"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="plank" x1="0" x2=".05" y2="1">
            <stop stopColor="#be805f" />
            <stop offset=".48" stopColor="#aa6546" />
            <stop offset="1" stopColor="#7a4236" />
          </linearGradient>
          <radialGradient id="glow">
            <stop stopColor="#ffe492" stopOpacity=".23" />
            <stop offset=".8" stopColor="#ffb66a" stopOpacity=".09" />
            <stop offset="1" stopColor="#441b23" stopOpacity=".15" />
          </radialGradient>
        </defs>
        <rect width="600" height="270" fill="url(#plank)" />
        {Array.from({ length: 9 }, (_, i) => (
          <g key={i} transform={"translate(0 " + i * 30 + ")"}>
            <rect
              width="600"
              height="30"
              fill={i % 3 === 0 ? "#ffd793" : "#5d212e"}
              opacity={i % 2 ? 0.095 : 0.04}
            />
            <path d="M0 0H600" stroke="#45222c" strokeOpacity=".44" />
            <path d="M0 1H600" stroke="#ffdd94" strokeOpacity=".38" />
            {Array.from({ length: 12 }, (_, k) => (
              <path
                key={k}
                d={
                  "M-10 " +
                  (2 + k * 2.3) +
                  "q " +
                  (66 + i * 4) +
                  " " +
                  5 * Math.sin(k + 2 * i) +
                  " 141 0 t160 0 t130 0 t190 0"
                }
                fill="none"
                stroke={k % 3 ? "#6e352e" : "#ffe19a"}
                strokeWidth={k % 3 ? 0.6 : 1.2}
                opacity=".21"
              />
            ))}
          </g>
        ))}
        <rect width="600" height="270" fill="url(#glow)" />
      </svg>
      <div className="inlay" />
      <div className="deskCenter">
        <div className="bookPile">
          <b />
          <b />
          <b>
            <span>✧</span>
          </b>
        </div>
        <Plant />
        <div className="deskCup">
          <i />
        </div>
      </div>
    </div>
  );
});

const Equipment = memo(function Equipment({ n }: { n: number }) {
  return (
    <svg className="seatGear" viewBox="0 0 144 170" aria-hidden="true">
      <rect
        y="86"
        x="22"
        width="100"
        height="73"
        rx="33"
        fill="#150e17"
        opacity=".6"
      />
      <rect
        y="80"
        x="22"
        width="100"
        height="72"
        rx="33"
        fill="#493449"
        stroke="#221725"
        strokeWidth="4"
      />
      <rect
        y="87"
        x="28"
        width="88"
        height="58"
        rx="29"
        fill="#654657"
        stroke="#bd8c79"
        strokeOpacity=".5"
        strokeDasharray="4 3"
      />
      <g transform={"rotate(" + (n % 2 ? 5 : -3) + " 72 41)"}>
        {n % 2 === 0 ? (
          <g>
            <rect x="35" y="15" width="74" height="49" rx="4" fill="#4e3031" />
            <rect x="35" y="11" width="74" height="50" rx="4" fill="#d1d2e1" />
            <rect x="34" y="5" width="76" height="20" rx="3" fill="#272438" />
            <rect
              x="37"
              y="7"
              width="70"
              height="14"
              rx="2"
              fill={["#9791ed", "#eda765", "#8bcfea"][n % 3]}
            />
            <path
              d="M42 11h16m-16 4h27m6 0h8"
              stroke="white"
              strokeWidth="2"
              opacity=".8"
            />
            <rect x="40" y="28" width="64" height="20" rx="2" fill="#48475a" />
            {Array.from({ length: 3 }, (_, j) => (
              <path
                key={j}
                d={"M42 " + (32 + 6 * j) + "h60"}
                stroke="#1d1d33"
                strokeWidth="4"
                strokeDasharray="5 2"
              />
            ))}
            <rect
              x="60"
              y="50"
              width="24"
              height="9"
              rx="2"
              fill="#afb1c1"
              stroke="#9697a7"
            />
          </g>
        ) : (
          <g>
            <rect x="33" y="11" width="78" height="55" rx="4" fill="#59262f" />
            <rect x="33" y="8" width="78" height="55" rx="4" fill="#405878" />
            <path
              d="M36 8q18 -5 36 1q18 -6 36 -1v50q-18 -5 -36 2q-18 -7 -36 -2z"
              fill="#ffedc8"
            />
            <path d="M72 10v50" stroke="#d4b991" strokeWidth="2" />
            <path d="M41 23h24m14 12h19" stroke="#ffbe69" strokeWidth="5" />
            {Array.from({ length: 7 }, (_, j) => (
              <path
                key={j}
                d={
                  "M41 " +
                  (16 + j * 5.4) +
                  "h" +
                  (20 + ((j * 7) % 8)) +
                  " M78 " +
                  (16 + j * 5.4) +
                  "h" +
                  (17 + ((j * 11) % 9))
                }
                stroke="#ab9282"
                strokeWidth="1.5"
              />
            ))}
            <path d="M115 16l6 37" stroke="#4f302f" strokeWidth="5" />
            <path d="M115 15l6 36" stroke="#f7ab47" strokeWidth="4" />
          </g>
        )}
      </g>
      <path
        d="M48 95 Q15 102 19 71 L32 49 M96 95 Q129 102 125 71 L112 49"
        fill="none"
        stroke="#392231"
        strokeWidth="25"
        strokeLinecap="round"
        opacity=".39"
      />
      <path
        d="M44 91 Q13 91 20 68 L35 46 M100 91 Q131 91 124 68 L109 46"
        stroke={["#eab188", "#c58566", "#f4c49b", "#ad6e50"][n % 4]}
        strokeWidth="15"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M48 93 Q9 96 20 68 L27 57 M96 93 Q135 96 124 68 L117 57"
        stroke="currentColor"
        strokeWidth="23"
        fill="none"
      />
      <path
        d="M48 93 Q9 96 20 68 L27 57 M96 93 Q135 96 124 68 L117 57"
        stroke="#241936"
        strokeOpacity=".22"
        strokeWidth="23"
        fill="none"
      />
      <path
        d="M14 72L24 55 M130 72L120 55"
        stroke="#fff"
        opacity=".32"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <rect x="26" y="77" width="92" height="48" rx="21" fill="currentColor" />
    </svg>
  );
});

export function Student({
  person,
  appearance,
  slot,
  self,
  now,
  base,
}: {
  person: Chair;
  appearance?: Appearance;
  slot: string;
  self: boolean;
  now: number;
  base: number;
}) {
  const active = person.running && person.expires > now;
  const elapsed =
    person.ms +
    (person.running ? Math.max(0, Math.min(person.expires, now) - base) : 0);
  const n = Array.from(person.handle).reduce((v, c) => v + c.charCodeAt(0), 0);
  return (
    <div
      className={"tableSeat " + slot + (self ? " isSelf" : "")}
      style={
        {
          "--shirt": appearance ? palettes[appearance.theme] : "#b9aad9",
        } as CSSProperties
      }
    >
      <div className="seated">
        <Equipment n={n} />
      </div>
      <div className="deskFace">
        {appearance ? (
          <PrivateImage
            width={40}
            height={40}
            alt=""
            src={photoURL(appearance, "avatar", person.handle)}
          />
        ) : (
          person.handle[0].toUpperCase()
        )}
      </div>
      <div className="seatLabel" title={"@" + person.handle}>
        <strong>{self ? "You" : "@" + person.handle}</strong>
        <span>
          <i
            className={active ? "onAir" : "atRest"}
            aria-label={active ? "Studying" : "Paused"}
            role="img"
          />
          {clockText(elapsed)}
        </span>
      </div>
      {person.cheer > 0 && now - person.cheer < 6500 && (
        <span
          key={person.cheer}
          className="tableCheer"
          aria-label="Encouragement"
        >
          ♥
        </span>
      )}
    </div>
  );
}
