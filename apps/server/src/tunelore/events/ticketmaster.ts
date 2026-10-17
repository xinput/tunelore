import { logger } from "../../tools/logger";
import { getTuneloreEnv } from "../env";
import type { TlEvent } from "../models";
import type { WatchedArtist } from "./geo";
import { parseCoord, pickThumbUrl } from "./thumb";
import { PROVIDER_TIMEOUT_MS } from "./timeout";

const TICKETMASTER_API =
  "https://app.ticketmaster.com/discovery/v2/events.json";

/* oxlint-disable @typescript-eslint/no-explicit-any */
type TmEvent = any;

async function fetchRawEvents(
  apiKey: string,
  lat: number,
  lon: number,
  radiusKm: number,
): Promise<TmEvent[]> {
  const all: TmEvent[] = [];
  let page = 0;
  let totalPages = 1;
  while (page < totalPages && page < 5) {
    const url = new URL(TICKETMASTER_API);
    url.searchParams.set("apikey", apiKey);
    url.searchParams.set("latlong", `${lat},${lon}`);
    url.searchParams.set("radius", String(radiusKm));
    url.searchParams.set("unit", "km");
    url.searchParams.set("classificationName", "music");
    url.searchParams.set("size", "200");
    url.searchParams.set("page", String(page));
    url.searchParams.set("sort", "date,asc");

    const res = await fetch(url.toString(), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Ticketmaster request failed: ${res.status}`);

    const data: any = await res.json();
    totalPages = data.page?.totalPages || 1;
    all.push(...(data._embedded?.events || []));
    page++;
  }
  return all;
}

export async function fetchTicketmasterEvents(
  lat: number,
  lon: number,
  radiusKm: number,
  artists: WatchedArtist[],
): Promise<TlEvent[]> {
  const apiKey = getTuneloreEnv().TICKETMASTER_API_KEY;
  if (!apiKey) return [];

  const byName = new Map(artists.map((a) => [a.name.toLowerCase(), a]));
  const raw = await fetchRawEvents(apiKey, lat, lon, radiusKm);
  const results: TlEvent[] = [];

  for (const event of raw) {
    const attractions: any[] = event._embedded?.attractions || [];
    let watched: WatchedArtist | undefined;
    let match: any;
    for (const a of attractions) {
      const w = a.name ? byName.get(a.name.toLowerCase()) : undefined;
      if (w) {
        watched = w;
        match = a;
        break;
      }
    }
    if (!watched) continue;

    const venue = event._embedded?.venues?.[0];
    const start = event.dates?.start;
    const datetime: string =
      start?.dateTime ||
      `${start?.localDate}T${start?.localTime || "20:00:00"}`;

    results.push({
      id: `tm_${event.id}`,
      provider: "ticketmaster",
      artistName: match.name,
      artistId: watched.id,
      eventName: event.name || match.name,
      performers: attractions.map((a) => a.name).filter(Boolean),
      venueName: venue?.name || "Unknown Venue",
      venueCity: venue?.city?.name || "Unknown City",
      venueLat: parseCoord(venue?.location?.latitude),
      venueLon: parseCoord(venue?.location?.longitude),
      datetime,
      ticketUrl: event.url || null,
      eventUrl: event.url || null,
      thumbUrl: pickThumbUrl(match.images) || pickThumbUrl(event.images || []),
    });
  }

  logger.debug(`[tunelore] Ticketmaster: ${results.length} matching events`);
  return results;
}
