import { parseLocalDate } from "../dates";
import type { ConcertListItemDto, EventFeedItem } from "../types";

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

export type UpcomingCardItem = {
  key: string;
  date: Date;
  title: string;
  venue: string;
  /** Detail page of a tracked concert. */
  href: string | null;
  going: boolean;
};

/** Eventim product id of a discovered event (`ev_<productId>_<artist>`). */
const productOf = (id: string) => /^ev_([^_]+)_/.exec(id)?.[1] ?? null;

/** The home card: tracked upcoming concerts first, then discovered ones the user does not track. */
export function mergeUpcoming(
  tracked: ConcertListItemDto[],
  discovered: EventFeedItem[],
  now: Date,
  max = 3,
): UpcomingCardItem[] {
  const mine = tracked
    .map((i) => ({ i, start: `${i.event.date}T${i.event.time ?? "20:00"}:00` }))
    .filter(
      ({ i, start }) =>
        upcomingUntil(i.event.endDate ?? start) >= now.getTime(),
    )
    .sort((a, b) => a.start.localeCompare(b.start))
    .map(
      ({ i, start }): UpcomingCardItem => ({
        key: i.event.key,
        date: eventDate(start) ?? new Date(start),
        title: i.event.title,
        venue: [i.event.venueName, i.event.city].filter(Boolean).join(" · "),
        href: `/concerts/${encodeURIComponent(i.event.key)}`,
        going: true,
      }),
    );
  const trackedProducts = new Set(
    tracked
      .filter(
        (i) =>
          i.event.source === "eventim" || i.event.key.startsWith("eventim:"),
      )
      .map((i) => i.event.key.slice("eventim:".length)),
  );
  const others = selectUpcoming(discovered, now, max)
    .filter((e) => !trackedProducts.has(productOf(e.id) ?? ""))
    .map(
      (e): UpcomingCardItem => ({
        key: e.id,
        date: eventDate(e.datetime) ?? new Date(e.datetime),
        title: e.isFestival && e.festivalName ? e.festivalName : e.artistName,
        venue: [e.venueName, e.venueCity].filter(Boolean).join(" · "),
        href: null,
        going: false,
      }),
    );
  return [...mine, ...others].slice(0, max);
}
