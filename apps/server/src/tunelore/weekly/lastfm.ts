import type {
  SpotifyAPI,
  SpotifySearchTrack,
} from "../../tools/apis/spotifyApi";
import { logger } from "../../tools/logger";
import { normalizeText, trackKey } from "./normalize";
import type { Played } from "./sources";
import type { WeeklyTrack } from "./types";

const API_URL = "https://ws.audioscrobbler.com/2.0/";
const UNWANTED_VERSION = /\b(live|remaster(ed)?|acoustic|demo)\b/i;
const TRACKS_PER_ARTIST = 2;
/** Last.fm error 6: the artist is unknown. Only that artist is skipped. */
const NOT_FOUND = 6;

async function unlessNotFound<T>(load: () => Promise<T[]>): Promise<T[]> {
  try {
    return await load();
  } catch (e) {
    if (e instanceof LastfmError && e.code === NOT_FOUND) {
      return [];
    }
    throw e;
  }
}

export class LastfmError extends Error {
  constructor(
    readonly code: number | string,
    message: string,
  ) {
    super(`Last.fm error ${code}: ${message}`);
  }
}

export type LastfmClient = {
  similarArtists(artist: string): Promise<{ name: string; match: number }[]>;
  topTracks(artist: string): Promise<{ title: string; artist: string }[]>;
};

type LastfmBody = {
  error?: number;
  message?: string;
  similarartists?: { artist?: { name: string; match: string }[] };
  toptracks?: { track?: { name: string; artist: { name: string } }[] };
};

/** Requests are sequential with `gapMs` between them (Last.fm asks for ≤5/s). */
export function createLastfmClient(
  apiKey: string,
  opts: {
    gapMs?: number;
    sleep?: (ms: number) => Promise<void>;
    timeoutMs?: number;
  } = {},
): LastfmClient {
  const gapMs = opts.gapMs ?? 250;
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const sleep =
    opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  let calls = 0;

  const call = async (
    method: string,
    artist: string,
    limit: number,
  ): Promise<LastfmBody> => {
    if (calls++ > 0) {
      await sleep(gapMs);
    }
    const url = new URL(API_URL);
    url.search = new URLSearchParams({
      method,
      artist,
      api_key: apiKey,
      format: "json",
      limit: String(limit),
      autocorrect: "1",
    }).toString();
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    const body = (await res.json().catch(() => null)) as LastfmBody | null;
    if (!res.ok || !body || body.error) {
      throw new LastfmError(
        body?.error ?? res.status,
        body?.message ?? res.statusText,
      );
    }
    return body;
  };

  return {
    async similarArtists(artist) {
      const body = await call("artist.getsimilar", artist, 20);
      return (body.similarartists?.artist ?? []).map((a) => ({
        name: a.name,
        match: Number(a.match) || 0,
      }));
    },
    async topTracks(artist) {
      const body = await call("artist.gettoptracks", artist, 10);
      return (body.toptracks?.track ?? []).map((t) => ({
        title: t.name,
        artist: t.artist.name,
      }));
    },
  };
}

/**
 * The Spotify result for a Last.fm track: same normalized primary artist and
 * title, preferring a studio version unless the Last.fm title names a live,
 * remastered, acoustic or demo version.
 */
export function pickSpotifyMatch(
  lastfmTitle: string,
  artist: string,
  results: SpotifySearchTrack[],
): SpotifySearchTrack | undefined {
  const wantArtist = normalizeText(artist);
  const wantTitle = normalizeText(lastfmTitle);
  const candidates = results.filter(
    (r) =>
      normalizeText(r.artists[0]?.name ?? "") === wantArtist &&
      normalizeText(r.name) === wantTitle,
  );
  const wantsVariant = UNWANTED_VERSION.test(lastfmTitle);
  return (
    candidates.find((r) => UNWANTED_VERSION.test(r.name) === wantsVariant) ??
    candidates[0]
  );
}

/** Similar artists summed over all seeds, best first; seeds left out. */
async function rankSimilarArtists(
  seeds: string[],
  lastfm: LastfmClient,
): Promise<string[]> {
  const seedKeys = new Set(seeds.map(normalizeText));
  const scores = new Map<string, { name: string; score: number }>();
  for (const seed of seeds) {
    for (const { name, match } of await unlessNotFound(() =>
      lastfm.similarArtists(seed),
    )) {
      const key = normalizeText(name);
      if (seedKeys.has(key)) continue;
      const entry = scores.get(key) ?? { name, score: 0 };
      entry.score += match;
      scores.set(key, entry);
    }
  }
  return [...scores.values()]
    .sort((a, b) => b.score - a.score)
    .map((e) => e.name);
}

async function searchOrEmpty(
  spotify: Pick<SpotifyAPI, "searchTracks">,
  title: string,
  artist: string,
): Promise<SpotifySearchTrack[]> {
  try {
    return await spotify.searchTracks(title, artist);
  } catch (e) {
    logger.warn(`Tunelore weekly: Spotify search for "${title}" failed`, e);
    return [];
  }
}

/**
 * Top tracks of artists similar to the seeds that the user has not played
 * recently. A Last.fm error ends the step with what was collected so far.
 */
export async function similarTracks(
  input: { seeds: string[]; played: Played; limit: number },
  deps: { lastfm: LastfmClient; spotify: Pick<SpotifyAPI, "searchTracks"> },
): Promise<WeeklyTrack[]> {
  const { seeds, played, limit } = input;
  const result: WeeklyTrack[] = [];
  const taken = new Set<string>();
  try {
    for (const artist of await rankSimilarArtists(seeds, deps.lastfm)) {
      if (result.length >= limit) break;
      let fromArtist = 0;
      for (const track of await unlessNotFound(() =>
        deps.lastfm.topTracks(artist),
      )) {
        if (fromArtist >= TRACKS_PER_ARTIST || result.length >= limit) break;
        if (played.keys.has(trackKey(track.artist, track.title))) continue;
        const match = pickSpotifyMatch(
          track.title,
          track.artist,
          await searchOrEmpty(deps.spotify, track.title, track.artist),
        );
        if (!match || played.ids.has(match.id) || taken.has(match.id)) {
          continue;
        }
        taken.add(match.id);
        result.push({
          id: match.id,
          uri: match.uri,
          artistName: match.artists[0]?.name ?? track.artist,
          title: match.name,
          source: "recommendation",
        });
        fromArtist += 1;
      }
    }
  } catch (e) {
    logger.warn("Tunelore weekly: Last.fm step ended early", e);
  }
  return result;
}
