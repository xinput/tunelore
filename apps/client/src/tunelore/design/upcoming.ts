import { parseLocalDate } from "../dates";
import type { EventFeedItem } from "../types";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const HAS_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/;

/** A concert's start: offset timestamps as instants, anything else as local time. */
export function eventDate(datetime: string): Date | null {
  if (HAS_OFFSET.test(datetime)) {
    const d = new Date(datetime);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return parseLocalDate(datetime);
}

/** Until when a concert counts as upcoming: date-only values last the whole local day. */
function upcomingUntil(datetime: string): number {
  const d = eventDate(datetime);
  if (!d) return Number.NaN;
  if (DATE_ONLY.test(datetime)) d.setHours(23, 59, 59, 999);
  return d.getTime();
}

/** The next `limit` concerts that are not over yet, soonest first. */
export function selectUpcoming(
  events: EventFeedItem[],
  now: Date,
  limit = 3,
): EventFeedItem[] {
  const t = now.getTime();
  const start = (e: EventFeedItem) => eventDate(e.datetime)?.getTime() ?? 0;
  return events
    .filter((e) => upcomingUntil(e.datetime) >= t)
    .sort((a, b) => start(a) - start(b))
    .slice(0, limit);
}
