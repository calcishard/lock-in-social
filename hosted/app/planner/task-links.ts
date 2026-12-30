import type { Item } from "@/app/model";

type SourceItem = Pick<Item, "c" | "title" | "source" | "url">;
export type TaskLink = { href: string; label: string };

const avenueHosts = new Set(["avenue.mcmaster.ca", "avenue.cllmcmaster.ca"]);
const avenueHome = "https://avenue.mcmaster.ca/";

function webUrl(value: string | undefined) {
  if (!value) return;
  try {
    const url = new URL(value);
    if (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
    )
      return url;
  } catch {}
}

// The course ID must come from an actual Avenue content or course URL.
export function avenueCourseHome(value: string | undefined) {
  const url = webUrl(value);
  if (!url || !avenueHosts.has(url.hostname)) return;
  const id =
    url.pathname.match(/^\/d2l\/home\/(\d+)\/?$/)?.[1] ||
    url.pathname.match(/^\/content\/enforced\/(\d+)-[^/]+\//)?.[1] ||
    url.pathname.match(/^\/d2l\/le\/content\/(\d+)\//)?.[1];
  if (id) return url.origin + "/d2l/home/" + id;
}

export function taskLinks(
  items: SourceItem[],
  courses: string[],
  configured: Record<string, string>,
) {
  const homes = new Map<number, string>();
  for (const item of items) {
    const home = avenueCourseHome(item.url);
    if (home && item.source.toLowerCase() === "avenue") homes.set(item.c, home);
  }
  const quickLinks = new Map(
    Object.entries(configured).map(([name, href]) => [
      name.trim().toLowerCase(),
      href,
    ]),
  );
  return (item: SourceItem): TaskLink | undefined => {
    const direct = webUrl(item.url);
    if (direct) {
      const site = avenueHosts.has(direct.hostname) ? " on Avenue" : "";
      return { href: direct.href, label: "Open " + item.title + site };
    }
    const source = item.source.trim();
    if (!source) return;
    const course = courses[item.c] || "Course";
    const key = source.toLowerCase();
    const courseLink = webUrl(
      quickLinks.get((course + " " + source).toLowerCase()) ||
        (key === "avenue" ? homes.get(item.c) : undefined),
    );
    if (courseLink)
      return {
        href: courseLink.href,
        label:
          "Open " +
          course +
          " on " +
          source +
          " (course page; direct item link unavailable)",
      };
    const portal = webUrl(
      quickLinks.get(key) || (key === "avenue" ? avenueHome : undefined),
    );
    if (portal)
      return {
        href: portal.href,
        label: "Open " + source + " (direct item link unavailable)",
      };
  };
}
