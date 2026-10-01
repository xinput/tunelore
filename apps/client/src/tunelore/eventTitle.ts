import type { EventFeedItem } from "./types";

export function getEventTitle(
  e: Pick<
    EventFeedItem,
    "isFestival" | "festivalName" | "eventName" | "artistName"
  >,
): string {
  if (e.isFestival) {
    return e.festivalName ?? e.eventName;
  }
  return e.eventName || e.artistName;
}
