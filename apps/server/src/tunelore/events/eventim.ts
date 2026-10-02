import { logger } from "../../tools/logger";
import type { TlEvent } from "../models";
import { isAddonProduct } from "./addons";
import type { WatchedArtist } from "./geo";
import { parseCoord } from "./thumb";

const EVENTIM_API =
  "https://public-api.eventim.com/websearch/search/api/exploration/v1/products";

/* oxlint-disable @typescript-eslint/no-explicit-any */
type EventimProduct = any;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function normalizeEventimEvent(
  product: EventimProduct,
  artist: WatchedArtist,
): TlEvent | null {
  const le = product.typeAttributes?.liveEntertainment;
  if (!le?.startDate || !/^\d{4}-\d{2}-\d{2}/.test(le.startDate)) return null;
  const loc = le.location || {};
  const geo = loc.geoLocation || {};
  const link: string = product.link || "";
  const fullLink = link.startsWith("http")
    ? link
    : link
      ? `https://www.eventim.de${link}`
      : "";
  return {
    id: `ev_${product.productId}_${artist.name.toLowerCase().replace(/[^a-z0-9]/g, "")}`,
    provider: "eventim",
    artistName: artist.name,
    artistId: artist.id,
    eventName: product.name || artist.name,
    performers: (product.attractions || [])
      .map((a: any) => a.name)
      .filter(Boolean),
    venueName: loc.name || "Unknown Venue",
    venueCity: loc.city || "Unknown City",
    // Accept both latitude/longitude and lat/lng field names; null = missing
    venueLat: parseCoord(geo.latitude ?? geo.lat),
    venueLon: parseCoord(geo.longitude ?? geo.lon ?? geo.lng),
    datetime: le.startDate.slice(0, 19),
    ticketUrl: fullLink || null,
    eventUrl: fullLink || null,
    thumbUrl: product.imageUrl || null,
  };
}

const TRIBUTE_RE =
  /\btribute\b|\bcover\s*band\b|\bcoverband\b|\bcover\s*show\b|\bsalute\s*to\b/i;

export async function fetchEventimEvents(
  artists: WatchedArtist[],
): Promise<{ events: TlEvent[]; hadError: boolean; searched: string[] }> {
  const allEvents: TlEvent[] = [];
  /** Artist ids whose search finished without errors; their stored rows can be replaced. */
  const searched: string[] = [];
  let hadError = false;
  for (const artist of artists) {
    let artistFailed = false;
    try {
      const artistEvents: TlEvent[] = [];
      let page = 1;
      let totalPages = 1;
      const artistLower = artist.name.toLowerCase();
      const escapedName = artistLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const wordBoundaryRe = new RegExp(
        `(?:^|[\\s,&/(])${escapedName}(?:[\\s,&/)]|$)`,
        "i",
      );
      // "Linkin Park by Living Theory" -- "{artist} by {tribute}" pattern
      const artistByRe = new RegExp(
        `^${escapedName}(?:\\s+\\([^)]*\\))?\\s+by\\s+`,
        "i",
      );
      // "VOILÀ - presents MOONBLOOM" -- the artist only presents someone else's show
      const presentsRe = new RegExp(
        `^${escapedName}\\s*[-–:]?\\s*(presents|präsentiert)\\b`,
        "i",
      );
      while (page <= totalPages && page <= 5) {
        const url = new URL(EVENTIM_API);
        url.searchParams.set("webId", "web__eventim-de");
        url.searchParams.set("language", "de");
        url.searchParams.set("search_term", artist.name);
        url.searchParams.set("categories", "Konzerte");
        // Keep the default relevance sort: the search is fuzzy ("Allt" also hits
        // "All", "Allie", "Alles", ...), and sorting by date pushes the artist's
        // own shows past the pages we read.
        url.searchParams.set("top", "50");
        url.searchParams.set("page", String(page));
        url.searchParams.set("retail_partner", "EVE");
        const res = await fetch(url.toString(), {
          headers: { Accept: "application/json" },
        });
        if (res.status === 429) {
          logger.warn("[tunelore] Eventim rate limited, stopping");
          hadError = true;
          return { events: allEvents, hadError, searched };
        }
        if (!res.ok) {
          logger.warn(
            `[tunelore] Eventim request failed for ${artist.name}: ${res.status}`,
          );
          hadError = true;
          artistFailed = true;
          break;
        }
        const data: any = await res.json();
        totalPages = data.totalPages || 1;
        for (const product of data.products || []) {
          const performers: string[] = (product.attractions || []).map(
            (a: any) => (a.name || "").toLowerCase(),
          );
          const exactMatch = performers.some((p) => p === artistLower);
          // Name-only matches are trusted only when Eventim lists no performers;
          // otherwise "Mr. President" in a Haddaway lineup would count as "President".
          const nameMatch =
            !exactMatch &&
            performers.length === 0 &&
            wordBoundaryRe.test(product.name || "");
          if (!exactMatch && !nameMatch) continue;
          const combinedText = [product.name || "", ...performers].join(" ");
          if (
            TRIBUTE_RE.test(combinedText) ||
            artistByRe.test(product.name || "") ||
            presentsRe.test(product.name || "")
          )
            continue;
          if (
            isAddonProduct(product.name, [
              artist.name,
              ...(product.attractions || []).map((a: any) => a.name || ""),
            ])
          )
            continue;
          const normalized = normalizeEventimEvent(product, artist);
          if (normalized) artistEvents.push(normalized);
        }
        page++;
        await sleep(100);
      }
      // Dedup multiple Eventim products for the same show (e.g. "Parkticket - X" vs "X")
      const rank = (e: TlEvent) =>
        e.eventName === artist.name
          ? 2
          : isAddonProduct(e.eventName, [artist.name, ...e.performers])
            ? 0
            : 1;
      const byDate = new Map<string, TlEvent>();
      for (const ev of artistEvents) {
        const dateKey = ev.datetime.slice(0, 10);
        const existing = byDate.get(dateKey);
        if (!existing || rank(ev) > rank(existing)) {
          byDate.set(dateKey, ev);
        } else if (
          rank(ev) === rank(existing) &&
          rank(ev) < 2 &&
          !existing.ticketUrl &&
          ev.ticketUrl
        ) {
          byDate.set(dateKey, ev);
        }
      }
      allEvents.push(...byDate.values());
      if (!artistFailed) searched.push(artist.id);
    } catch (err) {
      logger.error(
        `[tunelore] Eventim fetch failed for ${artist.name}: ${(err as Error).message}`,
      );
      hadError = true;
    }
  }
  return { events: allEvents, hadError, searched };
}
