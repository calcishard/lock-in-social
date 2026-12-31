import type { Theme } from "@/app/profile/appearance";

// The standalone icon and the in-app badge use the same swatches.
export const brandColors: Record<Theme, string> = {
  Sakura: "#ef458d",
  Lime: "#a1ac39",
  Violet: "#896ef6",
  Ocean: "#4389ce",
  Mint: "#2c9d83",
  Ember: "#e26339",
  Honey: "#ce901b",
  Graphite: "#767d8c",
};
export function brandFiles(theme: Theme) {
  const base = "/brand/" + theme;
  return {
    icon: base + "/lock-in.svg",
    apple: base + "/lock-in.svg",
    manifest: base + "/app.webmanifest",
  };
}
