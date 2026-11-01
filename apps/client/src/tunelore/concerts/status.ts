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

/** Whole days from `from` to `to`, both "YYYY-MM-DD". */
function daysBetween(from: string, to: string): number {
  const utc = (d: string) =>
    Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

type EventDays = Pick<ConcertEventDto, "date" | "endDate">;

/** Whole days from today to the first day; negative once it has started. */
export function daysUntil(e: Pick<ConcertEventDto, "date">, now: Date): number {
  return daysBetween(localIsoDate(now), e.date);
}

/** The last day of the event is before today: no tickets or calendar any more. */
export function isPast(e: EventDays, now: Date): boolean {
  return (e.endDate ?? e.date) < localIsoDate(now);
}

/** The first day has come: setlists can exist. */
export function hasStarted(e: EventDays, now: Date): boolean {
  return e.date <= localIsoDate(now);
}

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

/** "In 3 weeks", "Today", "4 weeks ago": how far the event is from today. */
export function whenLabel(e: EventDays, now: Date): string {
  const today = localIsoDate(now);
  const until = daysBetween(today, e.date);
  const since = daysBetween(e.endDate ?? e.date, today);
  if (until === 0) return "Today";
  if (until < 0 && since <= 0) return "Now on";
  if (until > 0) {
    if (until === 1) return "Tomorrow";
    if (until < 14) return `In ${until} days`;
    if (until < 60) return `In ${plural(Math.round(until / 7), "week")}`;
    if (until < 365) return `In ${plural(Math.round(until / 30), "month")}`;
    return `In ${plural(Math.floor(until / 365), "year")}`;
  }
  if (since === 1) return "Yesterday";
  if (since < 14) return `${since} days ago`;
  if (since < 60) return `${plural(Math.round(since / 7), "week")} ago`;
  if (since < 365) return `${plural(Math.round(since / 30), "month")} ago`;
  return `${plural(Math.floor(since / 365), "year")} ago`;
}

/** Scores are stored out of 10 and shown as 5 stars in half steps. */
export function starsFromScore(score: number | null): number | null {
  return score === null ? null : score / 2;
}

export function scoreFromStars(stars: number | null): number | null {
  return stars === null ? null : stars * 2;
}

/** Two letters for an artist avatar: first letters of two words, else the first two. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const two =
    words.length > 1 ? words[0]![0]! + words[1]![0]! : words[0]!.slice(0, 2);
  return two.toUpperCase();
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
