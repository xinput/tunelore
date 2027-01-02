import type { TlSongInfo } from "../models";
import { getJson, type Sleep } from "./http";
import {
  creditsArtist,
  sameTitle,
  sameVersion,
  searchTitle,
  variantWords,
} from "./titles";

const API_URL = "https://lrclib.net/api";
/** A lyrics entry this many seconds longer or shorter is another version. */
const DURATION_TOLERANCE_S = 3;

type LrclibEntry = {
  trackName: string;
  artistName: string;
  duration: number;
  instrumental: boolean;
  plainLyrics: string | null;
  syncedLyrics: string | null;
};

export type SongQuery = {
  title: string;
  artist: string;
  album: string;
  durationMs: number;
};

/** "[00:27.93] Karma police" → "Karma police". */
export function stripTimestamps(lrc: string): string {
  return lrc
    .split("\n")
    .map((line) => line.replace(/^(\[\d+:\d+(?:[.:]\d+)?\])+\s?/, ""))
    .join("\n")
    .trim();
}

export function toLyrics(entry: LrclibEntry): TlSongInfo["lyrics"] {
  const synced = entry.syncedLyrics?.trim() || null;
  const plain =
    entry.plainLyrics?.trim() || (synced ? stripTimestamps(synced) : "");
  if (!plain && !entry.instrumental) return null;
  return { plain, synced, instrumental: entry.instrumental };
}

/**
 * Lyrics from LRCLIB: the exact match on title, artist, album and duration
 * first, then a search by the title without suffixes like "- Remastered 2009".
 * The search is a loose text match, so it keeps only entries of the same song,
 * artist and version, within a few seconds of its length.
 */
export async function findLyrics(
  q: SongQuery,
  opts: { sleep?: Sleep } = {},
): Promise<TlSongInfo["lyrics"]> {
  const seconds = Math.round(q.durationMs / 1000);
  const exact = new URL(`${API_URL}/get`);
  exact.search = new URLSearchParams({
    track_name: q.title,
    artist_name: q.artist,
    album_name: q.album,
    duration: String(seconds),
  }).toString();
  const hit = await getJson<LrclibEntry>("LRCLIB", exact, opts);
  if (hit) {
    const lyrics = toLyrics(hit);
    if (lyrics) return lyrics;
  }

  const search = new URL(`${API_URL}/search`);
  search.search = new URLSearchParams({
    track_name: [searchTitle(q.title), ...variantWords(q.title)].join(" "),
    artist_name: q.artist,
  }).toString();
  const results = (await getJson<LrclibEntry[]>("LRCLIB", search, opts)) ?? [];
  const close = results
    .filter(
      (r) =>
        Math.abs(r.duration - seconds) <= DURATION_TOLERANCE_S &&
        sameTitle(q.title, r.trackName) &&
        sameVersion(q.title, r.trackName) &&
        creditsArtist(r.artistName, q.artist),
    )
    .sort(
      (a, b) =>
        Number(Boolean(b.syncedLyrics)) - Number(Boolean(a.syncedLyrics)) ||
        Math.abs(a.duration - seconds) - Math.abs(b.duration - seconds),
    );
  for (const entry of close) {
    const lyrics = toLyrics(entry);
    if (lyrics) return lyrics;
  }
  return null;
}
