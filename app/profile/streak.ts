export const tiers = [
  { days: 0, color: "#b9aeb5", name: "Unlit" },
  { days: 1, color: "#ffa953", name: "Orange" },
  { days: 3, color: "#ff726b", name: "Coral" },
  { days: 7, color: "#ff70ad", name: "Pink" },
  { days: 14, color: "#c596ff", name: "Violet" },
  { days: 30, color: "#69baff", name: "Blue" },
  { days: 60, color: "#62ebd7", name: "Turquoise" },
  { days: 90, color: "#ffda58", name: "Gold" },
] as const;
export function tierFor(days: number) {
  const next = tiers.findIndex((t) => t.days > days);
  return {
    current: tiers[next === -1 ? tiers.length - 1 : Math.max(0, next - 1)],
    next: tiers[next],
  };
}
