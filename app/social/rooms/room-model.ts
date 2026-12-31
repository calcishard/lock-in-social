export const grace = 75_000;
export type Chair = {
  handle: string;
  ms: number;
  running: boolean;
  cheer: number;
  expires: number;
};
export type RoomInfo = { id: string; title: string };
export type MyChair = Chair & {
  session: string;
  unbound?: boolean;
  course: number;
  room: string;
  day: string;
};
export type TableState = {
  now: number;
  choices: RoomInfo[];
  selected: string;
  people: Chair[];
  mine: MyChair | null;
  closed: boolean;
};
export type SessionReceipt = {
  ms: number;
  added: number;
  course: number;
  day: string;
  medals: string[];
  total: number;
};
export const clockText = (ms: number) => {
  const n = Math.floor(Math.max(0, ms) / 1000);
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
};
