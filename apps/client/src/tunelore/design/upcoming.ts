import type { EventFeedItem } from "../types";

/** The next `limit` concerts that have not started yet, soonest first. */
export function selectUpcoming(
  events: EventFeedItem[],
  now: Date,
  limit = 3,
): EventFeedItem[] {
  const t = now.getTime();
  return events
    .filter((e) => Date.parse(e.datetime) >= t)
    .sort((a, b) => Date.parse(a.datetime) - Date.parse(b.datetime))
    .slice(0, limit);
}
