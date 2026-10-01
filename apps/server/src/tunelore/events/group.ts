import type { TlEvent } from "../models";

export type DisplayEvent = TlEvent & {
  isFestival: boolean;
  festivalName: string | null;
  artists: { name: string; artistId: string | null }[];
};

function uniqueArtists(group: TlEvent[]): DisplayEvent["artists"] {
  const seen = new Map<string, DisplayEvent["artists"][number]>();
  for (const e of group) {
    const key = e.artistName.toLowerCase();
    if (!seen.has(key))
      seen.set(key, { name: e.artistName, artistId: e.artistId });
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

/** Collapse same-venue/same-day events: duplicates of one artist, or a festival of several. */
export function groupEventsForDisplay(events: TlEvent[]): DisplayEvent[] {
  const groups = new Map<string, TlEvent[]>();
  for (const event of events) {
    const key = `${(event.venueName ?? "").toLowerCase()}|${event.datetime.slice(0, 10)}`;
    const list = groups.get(key);
    if (list) list.push(event);
    else groups.set(key, [event]);
  }

  const result: DisplayEvent[] = [];
  for (const group of groups.values()) {
    const primary = group[0]!;
    if (group.length === 1) {
      result.push(plain(primary, group));
      continue;
    }
    const artists = uniqueArtists(group);
    if (artists.length === 1) {
      // Same artist, multiple ticket-zone products: pick the cleanest
      const clean =
        group.find((e) => e.eventName === e.artistName) ||
        group.find((e) => e.ticketUrl) ||
        primary;
      result.push(plain(clean, group));
      continue;
    }
    const venueName = primary.venueName ?? "";
    const festivalName =
      group.find((e) => e.eventName && e.eventName !== e.artistName)
        ?.eventName || venueName;
    result.push({
      ...primary,
      id: `festival_${venueName}_${primary.datetime.slice(0, 10)}`.replace(
        /[^\w-]/g,
        "_",
      ),
      isFestival: true,
      festivalName,
      artistName: artists.map((a) => a.name).join(" · "),
      artistId: null,
      thumbUrl: group.find((e) => e.thumbUrl)?.thumbUrl ?? null,
      ticketUrl: group.find((e) => e.ticketUrl)?.ticketUrl ?? null,
      artists,
    });
  }
  result.sort((a, b) => a.datetime.localeCompare(b.datetime));
  return result;
}
