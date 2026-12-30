// Only cache formatters, never a date, account or course. Bound the cache
// because multiple time zones can share the same worker.
const formats = new Map<string, Intl.DateTimeFormat>();
function formatter(locale: string, options: Intl.DateTimeFormatOptions) {
  const key = locale + JSON.stringify(options);
  const cached = formats.get(key);
  if (cached) return cached;
  const format = new Intl.DateTimeFormat(locale, options);
  if (formats.size >= 48) formats.clear();
  formats.set(key, format);
  return format;
}
export const todayISO = (timeZone?: string, date = new Date()) =>
  formatter("sv-SE", { timeZone }).format(date);
export const fmt = (
  d: string,
  opt: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" },
) => {
  const date = new Date(d + "T12:00:00");
  return Number.isNaN(date.getTime())
    ? ""
    : formatter("en-US", opt).format(date);
};
export const add = (d: string, n: number) =>
  new Date(Date.parse(d + "T12:00Z") + n * 86400000).toISOString().slice(0, 10);
export const days = (a: string, b: string) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
export const weekStart = (d: string) =>
  add(d, -((new Date(d + "T12:00Z").getUTCDay() + 6) % 7));
export const duration = (m: number) =>
  m >= 60
    ? Math.floor(m / 60) + "h" + (m % 60 ? " " + (m % 60) + "m" : "")
    : m + "m";
export const clock = (t: string) =>
  t
    ? (+t.slice(0, 2) % 12 || 12) +
      t.slice(2) +
      (+t.slice(0, 2) < 12 ? " AM" : " PM")
    : "";
export const localTime = (timeZone?: string, d = new Date()) =>
  formatter("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
