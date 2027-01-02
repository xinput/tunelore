import { logger } from "../../tools/logger";
import type { TlEvent } from "../models";
import { isAddonProduct, isSeatingProduct } from "./addons";
import type { WatchedArtist } from "./geo";
import { parseCoord } from "./thumb";
import { PROVIDER_TIMEOUT_MS } from "./timeout";

/** Compare names ignoring case, accents, stray whitespace and "&" vs "and". */
export function normName(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\s+/g, " ")
    .trim();
}

const EVENTIM_API =
  "https://public-api.eventim.com/websearch/search/api/exploration/v1/products";

/* oxlint-disable @typescript-eslint/no-explicit-any */
type EventimProduct = any;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** One page of the Eventim concert search for a term. */
function eventimSearchUrl(term: string, page: number): string {
  const url = new URL(EVENTIM_API);
  url.searchParams.set("webId", "web__eventim-de");
  url.searchParams.set("language", "de");
  url.searchParams.set("search_term", term);
  url.searchParams.set("categories", "Konzerte");
  // Keep the default relevance sort: the search is fuzzy ("Allt" also hits
  // "All", "Allie", "Alles", ...), and sorting by date pushes the artist's
  // own shows past the pages we read.
  url.searchParams.set("top", "50");
  url.searchParams.set("page", String(page));
  url.searchParams.set("retail_partner", "EVE");
  return url.toString();
}

export class EventimError extends Error {
  override name = "EventimError";
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

/** Raw products of one page of the Eventim concert search. */
export async function fetchEventimProducts(
  term: string,
  page: number,
): Promise<{ products: EventimProduct[]; totalPages: number }> {
  let res: Response;
  try {
    res = await fetch(eventimSearchUrl(term, page), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
  } catch (e) {
    throw new EventimError(`Eventim request failed: ${(e as Error).message}`);
  }
  if (!res.ok) throw new EventimError(`Eventim HTTP ${res.status}`, res.status);
  const data: any = await res.json();
  return { products: data.products ?? [], totalPages: data.totalPages || 1 };
}

/**
 * Stored ids keep the ASCII artist name, so existing alerts and hidden events
 * still match. A name without ASCII letters or digits (Japanese, Cyrillic)
 * would give the same id for every such artist: use the Spotify id instead.
 */
export function eventimId(productId: string, artist: WatchedArtist): string {
  const ascii = artist.name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return `ev_${productId}_${ascii || artist.id}`;
}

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
    id: eventimId(product.productId, artist),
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
): Promise<{
  events: TlEvent[];
  hadError: boolean;
  searched: string[];
  failed: WatchedArtist[];
}> {
  const allEvents: TlEvent[] = [];
  /** Artist ids whose search finished without errors; their stored rows can be replaced. */
  const searched: string[] = [];
  /** Artists whose search failed or was not made; the fallbacks look for them. */
  const failed: WatchedArtist[] = [];
  let hadError = false;
  for (const [i, artist] of artists.entries()) {
    let artistFailed = false;
    try {
      const artistEvents: TlEvent[] = [];
      let page = 1;
      let totalPages = 1;
      const artistNorm = normName(artist.name);
      const escapedName = artistNorm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const wordBoundaryRe = new RegExp(
        `(?:^|[\\s,/(])${escapedName}(?:[\\s,/)]|$)`,
      );
      // "Beartooth - Live 2026": the product is named after the artist
      const leadRe = new RegExp(
        `^${escapedName}(?:\\s*[-–—:|,(]|\\s+(live|tour|tournee)\\b|$)`,
      );
      // "Linkin Park by Living Theory" -- "{artist} by {tribute}" pattern
      const artistByRe = new RegExp(
        `^${escapedName}(?:\\s+\\([^)]*\\))?\\s+by\\s+`,
      );
      // "VOILÀ - presents MOONBLOOM" -- the artist only presents someone else's show
      const presentsRe = new RegExp(
        `^${escapedName}\\s*[-–—:]?\\s*(presents|prasentiert)\\b`,
      );
      let sawProducts = false;
      while (page <= totalPages && page <= 5) {
        const res = await fetch(eventimSearchUrl(artist.name, page), {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        });
        if (res.status === 429) {
          logger.warn("[tunelore] Eventim rate limited, stopping");
          hadError = true;
          failed.push(...artists.slice(i));
          return { events: allEvents, hadError, searched, failed };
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
        if ((data.products || []).length > 0) sawProducts = true;
        for (const product of data.products || []) {
          const productName = normName(product.name || "");
          const performers: string[] = (product.attractions || [])
            .map((a: any) => normName(a.name || ""))
            .filter(Boolean);
          const exactMatch = performers.includes(artistNorm);
          // Name matches inside the title count only when Eventim lists no
          // performers, otherwise "Mr. President" in a Haddaway lineup would
          // count as "President". A product named after the artist always counts.
          const nameMatch =
            !exactMatch &&
            (leadRe.test(productName) ||
              (performers.length === 0 && wordBoundaryRe.test(productName)));
          if (!exactMatch && !nameMatch) continue;
          const combinedText = [productName, ...performers].join(" ");
          if (
            TRIBUTE_RE.test(combinedText) ||
            artistByRe.test(productName) ||
            presentsRe.test(productName)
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
      // Dedup multiple Eventim products for the same show (e.g. "Parkticket - X" vs "X").
      // Keyed by start time, so a matinee and an evening show on one day both stay.
      const rank = (e: TlEvent) => {
        const names = [artist.name, ...e.performers];
        if (e.eventName === artist.name) return 3;
        if (isAddonProduct(e.eventName, names)) return 0;
        if (isSeatingProduct(e.eventName, names)) return 1;
        return 2;
      };
      const byDate = new Map<string, TlEvent>();
      for (const ev of artistEvents) {
        const dateKey = ev.datetime.slice(0, 16);
        const existing = byDate.get(dateKey);
        if (!existing || rank(ev) > rank(existing)) {
          byDate.set(dateKey, ev);
        } else if (
          rank(ev) === rank(existing) &&
          rank(ev) < 3 &&
          !existing.ticketUrl &&
          ev.ticketUrl
        ) {
          byDate.set(dateKey, ev);
        }
      }
      allEvents.push(...byDate.values());
      // An empty answer may be an API glitch: only a real result replaces stored rows
      if (!artistFailed && sawProducts) searched.push(artist.id);
      if (artistFailed) failed.push(artist);
    } catch (err) {
      logger.error(
        `[tunelore] Eventim fetch failed for ${artist.name}: ${(err as Error).message}`,
      );
      hadError = true;
      failed.push(artist);
    }
  }
  return { events: allEvents, hadError, searched, failed };
}
