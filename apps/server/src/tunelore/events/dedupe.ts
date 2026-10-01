import type { TlEvent } from "../models";

/** One event per artist and day; first wins unless it lacks a ticket link and a later one has it. */
export function deduplicateEvents(events: TlEvent[]): TlEvent[] {
  const seen = new Map<string, TlEvent>();
  for (const event of events) {
    const key = `${(event.artistName || "").toLowerCase()}_${(event.datetime || "").slice(0, 10)}`;
    const existing = seen.get(key);
    if (!existing) seen.set(key, event);
    else if (!existing.ticketUrl && event.ticketUrl) seen.set(key, event);
  }
  return [...seen.values()];
}
