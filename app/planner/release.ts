import type { Item } from "@/app/model";

// A due date is not evidence that the assignment has opened. Older imports
// used today's date as a fallback; an empty sourceKey flags that ambiguity.
export function releaseDay(item: Item): string {
  if (item.releaseOrigin === "manual" || item.releaseOrigin === "portal")
    return item.assigned;
  if (item.availableSince) return item.availableSince;
  if (item.releaseOrigin === "unknown" || item.sourceKey === "") return "";
  return item.assigned;
}
