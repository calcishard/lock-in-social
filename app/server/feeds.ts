import { todayISO } from "@/app/dates";
import { keepTerm, load, secret, write } from "@/app/server/store";
import { parseCalendarResult, reconcileCalendar } from "@/app/sync/imports";
import { recordImport } from "@/app/sync/sync-history";

export type Feed = "Avenue" | "Mosaic";
type Link = { url: string; checked: number; count: number };
type Subscriptions = Partial<Record<Feed, Link>>;
export async function active(id: string): Promise<Subscriptions> {
  return (await secret("feeds:" + id)) || {};
}

export function describe(subs: Subscriptions) {
  return Object.entries(subs).map(([source, v]) => ({
    source,
    count: v.count,
    checked: v.checked,
  }));
}

export async function disconnect(id: string, source: Feed) {
  const snapshot = await load(id);
  const scope = snapshot.data.semesterId || "";
  const feeds = await active(id);
  delete feeds[source];
  const health = (await secret("health:" + id)) || {};
  delete health[source];
  await keepTerm(id, "health", health, scope);
  if (!(await keepTerm(id, "feeds", feeds, scope)))
    throw Error("Semester changed.");
  return describe(feeds);
}
async function runRefresh(
  id: string,
  source: Feed,
  url?: string,
  force = false,
  scope = "",
) {
  const feeds = await active(id);
  const prev = feeds[source];
  if (!url && !prev) return null;
  if (!url && !force && prev && Date.now() - prev.checked < 3600000)
    return null;
  const link = new URL(
    (url || prev!.url).trim().replace(/^webcal:/i, "https:"),
  );
  const valid =
    source === "Avenue"
      ? ["avenue.cllmcmaster.ca", "avenue.mcmaster.ca"].includes(
          link.hostname,
        ) && /calendar/i.test(link.pathname)
      : [
          "outlook.office365.com",
          "outlook.office.com",
          "outlook.live.com",
          "timetabletooutlook.mcmaster.ca",
        ].includes(link.hostname) && /\.ics$/i.test(link.pathname);
  if (
    !valid ||
    link.protocol !== "https:" ||
    link.username ||
    link.password ||
    link.port
  )
    throw Error();
  const res = await fetch(link.href, {
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok || Number(res.headers.get("content-length")) > 3500000)
    throw Error();
  let raw = "";
  const stream = res.body?.getReader(),
    dec = new TextDecoder();
  if (!stream) throw Error();
  while (true) {
    const { done, value } = await stream.read();
    if (done) break;
    raw += dec.decode(value, { stream: true });
    if (raw.length > 3500000) {
      await stream.cancel();
      throw Error();
    }
  }
  if (!raw.includes("BEGIN:VCALENDAR")) throw Error();
  const snapshot = await load(id);
  const { data } = snapshot;
  if (data.semesterId !== scope) throw Error("Semester changed.");
  const today = todayISO(data.zone);
  const calendar = await parseCalendarResult(raw, source, -2, data);
  const input = calendar.items
    .filter((x) => !data.excluded?.includes(x.c) && x.date >= today)
    .map((i) => ({
      ...i,
      notes: "",
      url: "",
      external: i.external,
    }));

  const beforeSave = await active(id);
  if (beforeSave[source]?.url !== prev?.url)
    throw Error("Subscription changed.");
  const result = reconcileCalendar(
    data,
    { ...calendar, items: input },
    source,
    today,
  );
  if (result.changed) {
    if (result.added || result.updated || result.held)
      result.data = recordImport(
        result.data,
        source,
        result.added,
        result.updated,
        result.held,
      ) as typeof result.data;
    if (!(await write(snapshot, result.data)))
      throw Error("Planner changed during refresh");
  }
  const current = await active(id);
  if (current[source]?.url !== prev?.url) throw Error("Subscription changed.");
  current[source] = {
    url: link.href,
    checked: Date.now(),
    count: input.length,
  };
  if (!(await keepTerm(id, "feeds", current, scope)))
    throw Error("Semester changed.");
  return {
    source,
    count: input.length,
    added: result.added,
    updated: result.updated,
    held: result.held,
    cancelled: result.cancelled,
  };
}

export async function refresh(
  id: string,
  source: Feed,
  url?: string,
  force = false,
) {
  const scope = (await load(id)).data.semesterId || "";
  try {
    const result = await runRefresh(id, source, url, force, scope);
    if (result)
      await keepTerm(
        id,
        "health",
        {
          ...(await secret("health:" + id)),
          [source]: { at: Date.now(), ok: true, ...result },
        },
        scope,
      );
    return result;
  } catch (err) {
    await keepTerm(
      id,
      "health",
      {
        ...(await secret("health:" + id)),
        [source]: { at: Date.now(), ok: false },
      },
      scope,
    );
    throw err;
  }
}

export async function refreshAll(id: string) {
  const out = [];
  for (const source of ["Avenue", "Mosaic"] as const) {
    try {
      const r = await refresh(id, source);
      if (r) out.push(r);
    } catch {
      out.push({
        source,
        error:
          "Calendar unavailable. Verify the subscription in Import & sync.",
      });
    }
  }
  return out;
}
