/**
 * Concert search: upcoming shows from Eventim, past shows from setlist.fm,
 * limited to the user's Radar area unless turned off. Ported from Medialore
 * `app/concerts/search.py`, `providers/eventim.py::search` and
 * `providers/setlistfm.py::search`.
 */
import type { Types } from "mongoose";

import { logger } from "../../tools/logger";
import { isAddonProduct, isSeatingProduct } from "../events/addons";
import { fetchEventimProducts, normName } from "../events/eventim";
import { haversineKm } from "../events/geo";
import {
  ConcertEventModel,
  ConcertModel,
  EventModel,
  type TlEvent,
} from "../models";
import { getSettings } from "../settings";
import { sameShow, type Tracked } from "./importSetlistfm";
import {
  getSetlistfmClient,
  RESULTS_PER_PAGE,
  type SetlistfmClient,
  type SfmSetlist,
} from "./setlistfm";
import {
  fromEventimProduct,
  fromSetlistfmBill,
  fromTlEvent,
  type Snapshot,
} from "./snapshot";
import { cityKey } from "./text";

/** Eventim pages read per search; later pages are mostly other acts. */
const EVENTIM_PAGES = 2;
/** setlist.fm pages read for an area search (100 shows); it has no distance filter. */
const AREA_PAGES = 5;
/** Eventim has no lookup by id: shows seen in a search stay trackable this long. */
const SEEN_MS = 30 * 24 * 60 * 60 * 1000;
const SEEN_MAX = 5000;

const TRIBUTE_RE =
  /\btribute\b|\bcover\s*band\b|\bcoverband\b|\bcover\s*show\b|\bsalute\s*to\b/i;

export type Area = { lat: number; lon: number; radiusKm: number };
export type SearchHit = { snapshot: Snapshot; tracked: boolean };
export type SearchSection = {
  hits: SearchHit[];
  total: number;
  page: number;
  /** Shows left out because they are outside the area. */
  hidden: number;
  error: string | null;
};
export type SearchQuery = {
  query: string;
  /** Past shows only: replaces the area. */
  city?: string;
  year?: number;
  nearby: boolean;
  page: number;
  /** "Show more" of one section: the other source is not asked. */
  only?: "upcoming" | "past";
};

const seen = new Map<string, { at: number; snapshot: Snapshot }>();

export function clearSearchCache(): void {
  seen.clear();
}

function remember(s: Snapshot): void {
  if (seen.size >= SEEN_MAX) seen.delete(seen.keys().next().value!);
  seen.set(s.key, { at: Date.now(), snapshot: s });
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * True when a normalized product name is named after the act or event:
 * "Beartooth - Live 2026", "Vainstream 2027 - Weekendticket".
 */
function leadsWith(name: string, queryNorm: string): boolean {
  return new RegExp(
    `^${escapeRe(queryNorm)}(?:\\s*[-–—:|,(]|\\s+(live|tour|tournee|\\d{4})\\b|$)`,
  ).test(name);
}

/** True when the product is a show of the searched act or event. */
function matches(product: any, queryNorm: string): boolean {
  const name = normName(product.name ?? "");
  const performers: string[] = (product.attractions ?? [])
    .map((a: any) => normName(a?.name ?? ""))
    .filter(Boolean);
  const q = escapeRe(queryNorm);
  const exact = performers.includes(queryNorm);
  const lead = leadsWith(name, queryNorm);
  // Inside the title only counts when Eventim lists no performers, otherwise
  // "Mr. President" in a Haddaway lineup would count as "President".
  const word =
    performers.length === 0 &&
    new RegExp(`(?:^|[\\s,/(])${q}(?:[\\s,/)]|$)`).test(name);
  if (!(exact || lead || word)) return false;
  if (TRIBUTE_RE.test([name, ...performers].join(" "))) return false;
  // "Linkin Park by Living Theory" and "VOILÀ presents MOONBLOOM"
  if (new RegExp(`^${q}(?:\\s+\\([^)]*\\))?\\s+by\\s+`).test(name))
    return false;
  if (new RegExp(`^${q}\\s*[-–—:]?\\s*(presents|prasentiert)\\b`).test(name))
    return false;
  const names = (product.attractions ?? []).map((a: any) => a?.name ?? "");
  return !isAddonProduct(product.name ?? "", [queryNorm, ...names]);
}

/**
 * Duplicate products of one show: the plain show product wins, then one
 * named after the query over a side event that only lists the act
 * ("Münster Monster Mastership" with performer "Vainstream").
 */
function rank(s: Snapshot, queryNorm: string): number {
  const names = [queryNorm, ...s.artists.map((a) => a.name)];
  const title = normName(s.title);
  if (title === queryNorm) return 4;
  if (isAddonProduct(s.title, names)) return 0;
  if (isSeatingProduct(s.title, names)) return 1;
  return leadsWith(title, queryNorm) ? 3 : 2;
}

/** Days a product spans: a festival pass beats a day ticket of the same rank. */
function span(s: Snapshot): number {
  return s.endDate ? Date.parse(s.endDate) - Date.parse(s.date) : 0;
}

function better(a: Snapshot, b: Snapshot, queryNorm: string): boolean {
  const byRank = rank(a, queryNorm) - rank(b, queryNorm);
  return byRank !== 0 ? byRank > 0 : span(a) > span(b);
}

/** Points without coordinates are kept: there is nothing to judge them by. */
function isNear(
  area: Area | null,
  lat: number | null,
  lon: number | null,
): boolean {
  if (!area || lat === null || lon === null) return true;
  return haversineKm(area.lat, area.lon, lat, lon) <= area.radiusKm;
}

function paginate<T>(items: T[], page: number): T[] {
  const start = (page - 1) * RESULTS_PER_PAGE;
  return items.slice(start, start + RESULTS_PER_PAGE);
}

async function eventimShows(query: string): Promise<Snapshot[]> {
  const queryNorm = normName(query);
  const best = new Map<string, Snapshot>();
  for (let page = 1; page <= EVENTIM_PAGES; page++) {
    const { products, totalPages } = await fetchEventimProducts(query, page);
    for (const product of products) {
      if (!matches(product, queryNorm)) continue;
      const s = fromEventimProduct(product);
      if (!s) continue;
      const key = `${s.date}|${cityKey(s.city)}`;
      const current = best.get(key);
      if (!current || better(s, current, queryNorm)) best.set(key, s);
    }
    if (page >= totalPages) break;
  }
  const shows = [...best.values()].sort((a, b) => a.date.localeCompare(b.date));
  shows.forEach(remember);
  return shows;
}

function groupByVenueDate(raws: SfmSetlist[]): Snapshot[] {
  const groups = new Map<string, SfmSetlist[]>();
  for (const raw of raws) {
    const key = `${raw.venue?.id}_${raw.eventDate}`;
    groups.set(key, [...(groups.get(key) ?? []), raw]);
  }
  return [...groups.values()].map((g) => fromSetlistfmBill(g));
}

async function setlistfmShows(
  client: SetlistfmClient,
  q: SearchQuery,
  area: Area | null,
): Promise<{ shows: Snapshot[]; total: number; hidden: number }> {
  const artist = await client.resolveArtist(q.query);
  if (!artist) return { shows: [], total: 0, hidden: 0 };
  const base = { artistMbid: artist.mbid, cityName: q.city, year: q.year };
  if (!area) {
    const r = await client.searchSetlists({ ...base, p: q.page });
    return { shows: groupByVenueDate(r.setlists), total: r.total, hidden: 0 };
  }
  const raws: SfmSetlist[] = [];
  for (let p = 1; p <= AREA_PAGES; p++) {
    const r = await client.searchSetlists({ ...base, p });
    raws.push(...r.setlists);
    if (p * r.perPage >= r.total) break;
  }
  const all = groupByVenueDate(raws);
  const near = all.filter((s) => isNear(area, s.lat, s.lon));
  return {
    shows: paginate(near, q.page),
    total: near.length,
    hidden: all.length - near.length,
  };
}

async function section(
  label: string,
  page: number,
  run: () => Promise<{ shows: Snapshot[]; total: number; hidden: number }>,
  isTracked: (s: Snapshot) => boolean,
): Promise<SearchSection> {
  try {
    const { shows, total, hidden } = await run();
    return {
      hits: shows.map((snapshot) => ({
        snapshot,
        tracked: isTracked(snapshot),
      })),
      total,
      page,
      hidden,
      error: null,
    };
  } catch (e) {
    logger.warn(`[tunelore] Concert search: ${label} failed`, e);
    return {
      hits: [],
      total: 0,
      page,
      hidden: 0,
      error: `${label} is unavailable right now.`,
    };
  }
}

/** The user's tracked events by key and as the same show (the other source's id). */
async function trackedLookup(
  userId: Types.ObjectId,
): Promise<(s: Snapshot) => boolean> {
  const keys = await ConcertModel.distinct("eventKey", { userId });
  const events = await ConcertEventModel.find(
    { key: { $in: keys } },
    { key: 1, date: 1, city: 1, venueName: 1, isFestival: 1 },
  ).lean();
  const byDateCity = new Map<string, Tracked[]>();
  for (const e of events) {
    const at = `${e.date}|${cityKey(e.city)}`;
    byDateCity.set(at, [...(byDateCity.get(at) ?? []), e]);
  }
  const byKey = new Set<string>(keys);
  return (s) =>
    byKey.has(s.key) ||
    (byDateCity.get(`${s.date}|${cityKey(s.city)}`) ?? []).some((e) =>
      sameShow(e, s),
    );
}

export async function searchConcerts(
  userId: Types.ObjectId,
  q: SearchQuery,
  now: Date,
  _tz: string,
): Promise<{
  upcoming: SearchSection;
  past: SearchSection;
  pastEnabled: boolean;
  area: Area | null;
}> {
  const { events } = await getSettings(userId);
  const area =
    q.nearby && events.lat !== null && events.lon !== null
      ? { lat: events.lat, lon: events.lon, radiusKm: events.radiusKm }
      : null;
  const isTracked = await trackedLookup(userId);
  const client = getSetlistfmClient();
  const today = now.toISOString().slice(0, 10);

  const skipped: SearchSection = {
    hits: [],
    total: 0,
    page: q.page,
    hidden: 0,
    error: null,
  };
  const [upcoming, past] = await Promise.all([
    q.only === "past"
      ? skipped
      : section(
          "Eventim",
          q.page,
          async () => {
            const shows = (await eventimShows(q.query)).filter(
              (s) => (s.endDate ?? s.date) >= today,
            );
            const near = shows.filter((s) => isNear(area, s.lat, s.lon));
            return {
              shows: paginate(near, q.page),
              total: near.length,
              hidden: shows.length - near.length,
            };
          },
          isTracked,
        ),
    client && q.only !== "upcoming"
      ? section(
          "setlist.fm",
          q.page,
          () => setlistfmShows(client, q, q.city ? null : area),
          isTracked,
        )
      : skipped,
  ]);
  return { upcoming, past, pastEnabled: client !== null, area };
}

/**
 * The full snapshot of an event to track: Eventim shows from a recent search
 * or from discovery, setlist.fm shows as the whole bill of venue and date.
 */
export async function resolveSnapshot(key: string): Promise<Snapshot | null> {
  const [source, id] = key.split(/:(.*)/s);
  if (!id) return null;
  if (source === "eventim") {
    const hit = seen.get(key);
    if (hit && Date.now() - hit.at < SEEN_MS) return hit.snapshot;
    const discovered = await EventModel.findOne({
      id: { $regex: `^ev_${escapeRe(id)}_` },
    }).lean<TlEvent>();
    return discovered ? fromTlEvent(discovered) : null;
  }
  if (source === "setlistfm") {
    const m = /^(.+)_(\d{4}-\d{2}-\d{2})$/.exec(id);
    const client = getSetlistfmClient();
    if (!m || !client) return null;
    const bill = await client.venueDay(m[1]!, m[2]!);
    return bill.length > 0 ? fromSetlistfmBill(bill) : null;
  }
  return null;
}
