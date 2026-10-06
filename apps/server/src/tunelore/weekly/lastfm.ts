import type { SpotifySearchTrack } from "../../tools/apis/spotifyApi";
import { normalizeText } from "./normalize";

const API_URL = "https://ws.audioscrobbler.com/2.0/";
const UNWANTED_VERSION = /\b(live|remaster(ed)?|acoustic|demo)\b/i;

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
