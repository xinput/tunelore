/**
 * setlist.fm API 1.0 for past concerts and their setlists.
 *
 * Free for non-commercial use only; every page that shows setlist data must
 * link back to setlist.fm. The API has no event entity: one setlist is one
 * act at one venue on one date, so a concert is grouped by venue and date.
 * Ported from Medialore `app/providers/setlistfm.py`.
 */
import { normName } from "../events/eventim";
import { concertsEnv } from "./env";
import { cityKey } from "./text";
import type { ParsedSetlist } from "./types";

const BASE_URL = "https://api.setlist.fm/rest/1.0";
/** Fixed by setlist.fm. */
export const RESULTS_PER_PAGE = 20;
/** A festival day of a big festival rarely has more than 100 setlists. */
const MAX_DAY_PAGES = 5;
const ARTIST_CACHE_MS = 7 * 24 * 60 * 60 * 1000;
/** setlist.fm allows about 2 requests per second per key. */
const MIN_GAP_MS = 600;
/** Wait before the one retry after a 429, unless Retry-After says more. */
const RETRY_AFTER_MS = 1500;
const STAGE_RE = /(^|[^\p{L}])(stage|bühne|buhne|tent|zelt)($|[^\p{L}])/iu;

export class SetlistfmError extends Error {
  override name = "SetlistfmError";
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

export type SfmArtist = { mbid: string; name: string; sortName?: string };

/** Raw setlist.fm setlist, typed for the fields Tunelore reads. */
export interface SfmSetlist {
  id: string;
  /** dd-MM-yyyy */
  eventDate: string;
  lastUpdated?: string;
  url?: string;
  info?: string;
  artist: { mbid?: string; name: string };
  tour?: { name?: string };
  venue: {
    id: string;
    name: string;
    city?: {
      name?: string;
      coords?: { lat?: number; long?: number };
      country?: { code?: string; name?: string };
    };
  };
  sets?: {
    set?: {
      name?: string;
      encore?: number;
      song?: {
        name?: string;
        tape?: boolean;
        info?: string;
        cover?: { name?: string };
        with?: { name?: string };
      }[];
    }[];
  };
}

export type SetlistPage = {
  setlists: SfmSetlist[];
  total: number;
  page: number;
  perPage: number;
};

export type SetlistQuery = {
  artistMbid?: string;
  cityName?: string;
  /** YYYY-MM-DD */
  date?: string;
  venueId?: string;
  year?: number;
  p?: number;
};

export interface SetlistfmClient {
  searchArtists(name: string): Promise<SfmArtist[]>;
  /** The act's mbid, preferring an exact name match; cached for 7 days. */
  resolveArtist(name: string): Promise<SfmArtist | null>;
  searchSetlists(q: SetlistQuery): Promise<SetlistPage>;
  /**
   * The act's setlists on that date in that city, or its only show that day
   * when the town may be the same one spelled differently.
   */
  findEvent(
    artist: string,
    isoDate: string,
    city: string,
  ): Promise<SfmSetlist[]>;
  /** Every setlist in a city on a date: all stages of a festival. */
  festivalDay(city: string, isoDate: string): Promise<SfmSetlist[]>;
  /** Every setlist at one venue on one date: the whole bill. */
  venueDay(venueId: string, isoDate: string): Promise<SfmSetlist[]>;
  userAttended(username: string, p?: number): Promise<SetlistPage>;
}

export function toIsoDate(apiDate: string): string {
  const [d, m, y] = apiDate.split("-");
  return `${y}-${m}-${d}`;
}

export function toApiDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  return `${d}-${m}-${y}`;
}

export function isStageName(name: string | null | undefined): boolean {
  return STAGE_RE.test(name ?? "");
}

/** Parse setlist.fm's lastUpdated ("2024-08-01T10:00:00.000+0000"). */
export function parseLastUpdated(
  value: string | null | undefined,
): Date | null {
  const m =
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?)([+-]\d{2})(\d{2})$/.exec(
      value ?? "",
    );
  if (!m) return null;
  const d = new Date(`${m[1]}${m[2]}:${m[3]}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "Nürburg/Eifel" -> "nurburg". */
export function sfmCityKey(city: string | null | undefined): string {
  return normName((city ?? "").split("/")[0] ?? "");
}

/**
 * Whether two names can be one town spelled differently: one contains the
 * other ("Frankfurt", "Frankfurt am Main"), they start with the same four
 * letters ("Luxemburg", "Luxembourg"), or one is unknown.
 */
function maybeSameTown(a: string, b: string): boolean {
  return a.includes(b) || b.includes(a) || a.slice(0, 4) === b.slice(0, 4);
}

/** One entry of `ConcertEvent.setlists` for a setlist.fm setlist. */
export function parseSetlist(raw: SfmSetlist): ParsedSetlist {
  return {
    setlist_id: raw.id ?? "",
    url: raw.url ?? "",
    tour: raw.tour?.name ?? "",
    date: toIsoDate(raw.eventDate),
    venue_id: raw.venue?.id ?? "",
    venue_name: raw.venue?.name ?? "",
    last_updated: raw.lastUpdated ?? "",
    sets: (raw.sets?.set ?? []).map((s) => ({
      name: s.name ?? "",
      encore: s.encore ?? 0,
      songs: (s.song ?? []).map((song) => ({
        name: song.name ?? "",
        cover: song.cover?.name ?? null,
        with: song.with?.name ?? null,
        tape: Boolean(song.tape),
        info: song.info ?? "",
      })),
    })),
  };
}

type RawPage = {
  setlist?: SfmSetlist[];
  artist?: SfmArtist[];
  total?: number;
  page?: number;
  itemsPerPage?: number;
};

function sleep(ms: number): Promise<void> {
  return ms > 0
    ? new Promise((resolve) => setTimeout(resolve, ms))
    : Promise.resolve();
}

export function createSetlistfmClient(opts: {
  apiKey: string;
  timeoutMs?: number;
  minGapMs?: number;
  retryAfterMs?: number;
}): SetlistfmClient {
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const minGapMs = opts.minGapMs ?? MIN_GAP_MS;
  const retryAfterMs = opts.retryAfterMs ?? RETRY_AFTER_MS;
  // Requests leave one at a time, at least minGapMs apart
  let queue: Promise<unknown> = Promise.resolve();
  let lastAt = 0;
  const artistCache = new Map<
    string,
    { at: number; artist: SfmArtist | null }
  >();

  function send(url: URL): Promise<Response> {
    const turn = queue.then(async () => {
      await sleep(lastAt + minGapMs - Date.now());
      lastAt = Date.now();
      try {
        return await fetch(url.toString(), {
          headers: { "x-api-key": opts.apiKey, Accept: "application/json" },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        throw new SetlistfmError(
          `setlist.fm request failed: ${(e as Error).message}`,
        );
      }
    });
    queue = turn.catch(() => undefined);
    return turn;
  }

  async function get(
    path: string,
    params: Record<string, string | number>,
  ): Promise<RawPage> {
    const url = new URL(`${BASE_URL}${path}`);
    for (const [k, v] of Object.entries(params))
      url.searchParams.set(k, String(v));
    let res = await send(url);
    if (res.status === 429) {
      const after = Number(res.headers.get("retry-after")) * 1000 || 0;
      await sleep(Math.max(retryAfterMs, after));
      res = await send(url);
    }
    // setlist.fm answers 404 for searches without results
    if (res.status === 404) return {};
    if (!res.ok)
      throw new SetlistfmError(`setlist.fm HTTP ${res.status}`, res.status);
    return (await res.json()) as RawPage;
  }

  function page(raw: RawPage): SetlistPage {
    return {
      setlists: raw.setlist ?? [],
      total: raw.total ?? 0,
      page: raw.page ?? 1,
      perPage: raw.itemsPerPage ?? RESULTS_PER_PAGE,
    };
  }

  async function searchSetlists(q: SetlistQuery): Promise<SetlistPage> {
    const params: Record<string, string | number> = {};
    if (q.artistMbid) params.artistMbid = q.artistMbid;
    if (q.cityName) params.cityName = q.cityName;
    if (q.date) params.date = toApiDate(q.date);
    if (q.venueId) params.venueId = q.venueId;
    if (q.year) params.year = q.year;
    if (q.p) params.p = q.p;
    return page(await get("/search/setlists", params));
  }

  async function searchArtists(name: string): Promise<SfmArtist[]> {
    const raw = await get("/search/artists", {
      artistName: name,
      sort: "relevance",
    });
    return raw.artist ?? [];
  }

  async function resolveArtist(name: string): Promise<SfmArtist | null> {
    const key = normName(name);
    const cached = artistCache.get(key);
    if (cached && Date.now() - cached.at < ARTIST_CACHE_MS)
      return cached.artist;
    const candidates = await searchArtists(name);
    const match =
      candidates.find((a) => normName(a.name) === key) ?? candidates[0];
    const artist = match ? { mbid: match.mbid, name: match.name } : null;
    artistCache.set(key, { at: Date.now(), artist });
    return artist;
  }

  return {
    searchArtists,
    resolveArtist,
    searchSetlists,

    async findEvent(artistName, isoDate, city) {
      const artist = await resolveArtist(artistName);
      // The best fuzzy hit is another act: its show is not this one
      if (!artist || normName(artist.name) !== normName(artistName)) return [];
      const { setlists } = await searchSetlists({
        artistMbid: artist.mbid,
        date: isoDate,
      });
      const wanted = cityKey(city);
      const matches = setlists.filter(
        (s) => cityKey(s.venue?.city?.name) === wanted,
      );
      if (matches.length > 0) return matches;
      // Eventim and setlist.fm spell some towns differently
      return setlists.length === 1 &&
        maybeSameTown(cityKey(setlists[0]!.venue?.city?.name), wanted)
        ? setlists
        : [];
    },

    async festivalDay(city, isoDate) {
      const all: SfmSetlist[] = [];
      for (let p = 1; p <= MAX_DAY_PAGES; p++) {
        const r = await searchSetlists({ cityName: city, date: isoDate, p });
        all.push(...r.setlists);
        if (p * r.perPage >= r.total) break;
      }
      return all;
    },

    async venueDay(venueId, isoDate) {
      return (await searchSetlists({ venueId, date: isoDate })).setlists;
    },

    async userAttended(username, p = 1) {
      return page(
        await get(`/user/${encodeURIComponent(username)}/attended`, { p }),
      );
    },
  };
}

let shared: { key: string; client: SetlistfmClient } | null = null;

/** The configured client, or null when no setlist.fm key is set. */
export function getSetlistfmClient(): SetlistfmClient | null {
  const key = concertsEnv().setlistfmKey;
  if (!key) return null;
  if (shared?.key !== key)
    shared = { key, client: createSetlistfmClient({ apiKey: key }) };
  return shared.client;
}
