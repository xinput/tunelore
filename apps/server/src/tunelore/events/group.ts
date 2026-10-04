import type { TlEvent } from "../models";
import { isAddonProduct, isSeatingProduct } from "./addons";

export type DisplayEvent = TlEvent & {
  isFestival: boolean;
  festivalName: string | null;
  artists: { name: string; artistId: string | null; eventIds: string[] }[];
};

function uniqueArtists(group: TlEvent[]): DisplayEvent["artists"] {
  const seen = new Map<string, DisplayEvent["artists"][number]>();
  for (const e of group) {
    const key = e.artistName.toLowerCase();
    const known = seen.get(key);
    if (known) known.eventIds.push(e.id);
    else
      seen.set(key, {
        name: e.artistName,
        artistId: e.artistId,
        eventIds: [e.id],
      });
  }
  return [...seen.values()];
}

function plain(e: TlEvent, group: TlEvent[]): DisplayEvent {
  return {
    ...e,
    isFestival: false,
    festivalName: null,
    artists: uniqueArtists(group),
  };
}

const FESTIVAL_NAME = /festival|\bopen[\s-]?air\b|\bfest\b/i;
const FESTIVAL_MIN_PERFORMERS = 6;
const FESTIVAL_MIN_SHOWS = 3;

/** Eventim stores one row per watched artist of a product (`ev_<productId>_<artist>`); those rows are one show. */
function showKey(e: TlEvent): string {
  const m = /^ev_([^_]+)_/.exec(e.id);
  return m ? `ev_${m[1]}` : e.id;
}

/**
 * A venue/day is a festival when its name says so, a product lists a long
 * lineup, or several separate shows happen there. Headliner plus support
 * acts on one ticket are a normal concert.
 */
function looksLikeFestival(group: TlEvent[]): boolean {
  return (
    group.some((e) => FESTIVAL_NAME.test(e.eventName ?? "")) ||
    group.some((e) => (e.performers?.length ?? 0) >= FESTIVAL_MIN_PERFORMERS) ||
    new Set(group.map(showKey)).size >= FESTIVAL_MIN_SHOWS
  );
}

function isSeating(e: TlEvent): boolean {
  return isSeatingProduct(e.eventName, [e.artistName, ...(e.performers ?? [])]);
}

/** Collapse same-venue/same-day events into one card: one show (with support acts) or a festival. */
export function groupEventsForDisplay(events: TlEvent[]): DisplayEvent[] {
  const groups = new Map<string, TlEvent[]>();
  for (const event of events) {
    const key = `${(event.venueName ?? "").toLowerCase()}|${event.datetime.slice(0, 10)}`;
    const list = groups.get(key);
    if (list) list.push(event);
    else groups.set(key, [event]);
  }

  const result: DisplayEvent[] = [];
  for (const unordered of groups.values()) {
    // Seating-zone products ("Loge / Premiumbereich - X") last, so the plain show wins
    const group = [
      ...unordered.filter((e) => !isSeating(e)),
      ...unordered.filter(isSeating),
    ];
    const primary = group[0]!;
    const artists = uniqueArtists(group);
    const titled =
      group.find(
        (e) =>
          e.eventName &&
          e.eventName !== e.artistName &&
          !isAddonProduct(e.eventName, [e.artistName, ...(e.performers ?? [])]),
      ) ?? null;

    if (looksLikeFestival(group)) {
      const venueName = primary.venueName ?? "";
      result.push({
        ...primary,
        id: `festival_${venueName}_${primary.datetime.slice(0, 10)}`.replace(
          /[^\w-]/g,
          "_",
        ),
        isFestival: true,
        festivalName: titled?.eventName || venueName,
        artistName: artists.map((a) => a.name).join(" · "),
        artistId: artists.length === 1 ? primary.artistId : null,
        thumbUrl: group.find((e) => e.thumbUrl)?.thumbUrl ?? null,
        ticketUrl: group.find((e) => e.ticketUrl)?.ticketUrl ?? null,
        artists,
      });
      continue;
    }

    if (artists.length === 1) {
      // Same artist, multiple ticket-zone products: pick the cleanest
      const clean =
        group.find((e) => e.eventName === e.artistName) ||
        group.find((e) => e.ticketUrl) ||
        primary;
      result.push(plain(clean, group));
      continue;
    }

    // One concert with several watched artists (headliner + support acts)
    const show =
      titled ??
      group.find(
        (e) =>
          !isAddonProduct(e.eventName, [e.artistName, ...(e.performers ?? [])]),
      ) ??
      primary;
    result.push({
      ...show,
      isFestival: false,
      festivalName: null,
      artistName: artists.map((a) => a.name).join(" · "),
      artistId: null,
      thumbUrl:
        show.thumbUrl ?? group.find((e) => e.thumbUrl)?.thumbUrl ?? null,
      ticketUrl:
        show.ticketUrl ?? group.find((e) => e.ticketUrl)?.ticketUrl ?? null,
      artists,
    });
  }
  result.sort((a, b) => a.datetime.localeCompare(b.datetime));
  return result;
}
