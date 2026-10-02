import type { EventFeedItem } from "../types";

/** Drop hidden artists from concert cards; cards without artists disappear. */
export function removeHidden(
  events: EventFeedItem[],
  hiddenIds: string[],
): EventFeedItem[] {
  const hidden = new Set(hiddenIds);
  return events.flatMap((e) => {
    const artists = e.artists.filter(
      (a) => !a.eventIds.some((id) => hidden.has(id)),
    );
    if (artists.length === e.artists.length) return [e];
    return artists.length > 0 ? [{ ...e, artists }] : [];
  });
}
