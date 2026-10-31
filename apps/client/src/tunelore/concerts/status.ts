import type {
  ConcertEventDto,
  ConcertListItemDto,
  ConcertStatus,
  EventFeedItem,
} from "../types";

const LABELS: Record<ConcertStatus, string> = {
  planning: "Planning",
  completed: "Went",
  dropped: "Dropped",
};

export function statusLabel(s: ConcertStatus): string {
  return LABELS[s];
}

function localIsoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A text line for an Eventim show that Eventim no longer lists, else null. */
export function listingNote(
  e: Pick<ConcertEventDto, "source" | "eventimListed">,
): string | null {
  return e.source === "eventim" && !e.eventimListed
    ? "Not on Eventim anymore"
    : null;
}

/** Local start "YYYY-MM-DDTHH:MM:SS"; 20:00 when the provider gave no time. */
export function concertStart(
  e: Pick<ConcertEventDto, "date" | "time">,
): string {
  return `${e.date}T${e.time ?? "20:00"}:00`;
}

/** A planned concert whose last day has passed: ask "Did you go?". */
export function isAwaitingAnswer(item: ConcertListItemDto, now: Date): boolean {
  const last = item.event.endDate ?? item.event.date;
  return item.entry.status === "planning" && last < localIsoDate(now);
}

/** The fields `downloadIcs` reads, built from a tracked concert. */
export function toIcsEvent(e: ConcertEventDto): EventFeedItem {
  const performers = e.artists.map((a) => a.name);
  return {
    id: e.key.replace(":", "-"),
    datetime: concertStart(e),
    isFestival: false,
    festivalName: null,
    eventName: e.title,
    artistName: performers[0] ?? e.title,
    performers,
    venueName: e.venueName,
    venueCity: e.city,
    ticketUrl: e.ticketUrl || null,
    eventUrl: null,
  } as unknown as EventFeedItem;
}
