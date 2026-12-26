import React from "react";
import { lettering } from "./lettering";
import { brandColors } from "./brand";

export function Logo({
  size = 48,
  label,
  color,
  tile = false,
}: {
  size?: number;
  label?: string;
  color?: string;
  tile?: boolean;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 1000 1000"
      className="lockBadge"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {tile && <rect width="1000" height="1000" fill="#1b171a" />}
      <g transform={tile ? "translate(70 70) scale(.86)" : undefined}>
        <circle
          cx="500"
          cy="500"
          r="475"
          fill={color ?? "var(--brand, " + brandColors.Sakura + ")"}
          stroke="white"
          strokeWidth="50"
        />
        <path transform="rotate(-9 500 500)" fill="white" d={lettering} />
      </g>
    </svg>
  );
}
