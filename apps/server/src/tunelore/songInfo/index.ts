import { AlbumModel, ArtistModel, TrackModel } from "../../database/Models";
import { logger } from "../../tools/logger";
import { getTuneloreEnv } from "../env";
import { SongInfoModel, type TlSongInfo } from "../models";
import { aboutFromLastfm, aboutFromWikipedia } from "./about";
import type { Sleep } from "./http";
import { findLyrics, type SongQuery } from "./lrclib";
import { findSong } from "./musicbrainz";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Lyrics and credits rarely change; look again after this. */
export const FRESH_MS = 90 * DAY_MS;
/** After a source failed (MusicBrainz is often "busy"), try again after this. */
export const RETRY_MS = 60 * 60 * 1000;

export type SongInfoDto = {
  lyrics: { plain: string; synced: boolean; instrumental: boolean } | null;
  credits: TlSongInfo["credits"];
  about: TlSongInfo["about"];
  musicbrainzUrl: string | null;
};

type Opts = { sleep?: Sleep; now?: () => Date };

export function toDto(info: TlSongInfo): SongInfoDto {
  return {
    lyrics: info.lyrics && {
      plain: info.lyrics.plain,
      synced: Boolean(info.lyrics.synced),
      instrumental: info.lyrics.instrumental,
    },
    credits: info.credits,
    about: info.about,
    musicbrainzUrl: info.mbid
      ? `https://musicbrainz.org/recording/${info.mbid}`
      : null,
  };
}

async function songQuery(trackId: string): Promise<SongQuery | null> {
  const track = await TrackModel.findOne(
    { id: trackId },
    { name: 1, artists: 1, album: 1, duration_ms: 1 },
  ).lean();
  if (!track) return null;
  const [artist, album] = await Promise.all([
    ArtistModel.findOne({ id: track.artists[0] }, { name: 1 }).lean(),
    AlbumModel.findOne({ id: track.album }, { name: 1 }).lean(),
  ]);
  if (!artist) return null;
  return {
    title: track.name,
    artist: artist.name,
    album: album?.name ?? "",
    durationMs: track.duration_ms,
  };
}

/**
 * Looks every source up once. A source that fails keeps the value cached
 * before (if any) and marks the result incomplete, so it is retried later.
 */
async function fetchSongInfo(
  trackId: string,
  q: SongQuery,
  previous: TlSongInfo | null,
  opts: Opts,
): Promise<TlSongInfo> {
  let complete = true;
  const attempt = async <T>(what: string, fn: () => Promise<T>, old: T) => {
    try {
      return await fn();
    } catch (e) {
      complete = false;
      logger.warn(`[songInfo] ${what} failed for ${trackId}: ${e}`);
      return old;
    }
  };

  const [lyrics, song] = await Promise.all([
    attempt("lyrics", () => findLyrics(q, opts), previous?.lyrics ?? null),
    attempt("MusicBrainz", () => findSong(q, { sleep: opts.sleep }), undefined),
  ]);

  let about = previous?.about ?? null;
  if (song?.wikidataId) {
    about = await attempt(
      "Wikipedia",
      () => aboutFromWikipedia(song.wikidataId!, opts),
      about,
    );
  } else if (song !== undefined) {
    about = null;
  }
  const lastfmKey = getTuneloreEnv().LASTFM_API_KEY;
  if (!about && lastfmKey) {
    about = await attempt(
      "Last.fm",
      () => aboutFromLastfm(lastfmKey, q.artist, q.title, opts),
      null,
    );
  }

  return {
    trackId,
    lyrics,
    credits:
      song === undefined ? (previous?.credits ?? []) : (song?.credits ?? []),
    about,
    mbid: song === undefined ? (previous?.mbid ?? null) : (song?.mbid ?? null),
    complete,
    fetchedAt: (opts.now ?? (() => new Date()))(),
  };
}

const inFlight = new Map<string, Promise<SongInfoDto | null>>();

/**
 * Lyrics, credits and background of a stored track, from the cache while it
 * is fresh. Null for a track Tunelore does not know. Requests for the same
 * track share one lookup.
 */
export function getSongInfo(
  trackId: string,
  opts: Opts = {},
): Promise<SongInfoDto | null> {
  const running = inFlight.get(trackId);
  if (running) return running;
  const job = (async () => {
    const now = (opts.now ?? (() => new Date()))();
    const cached = await SongInfoModel.findOne({ trackId }).lean();
    if (cached) {
      const age = now.getTime() - cached.fetchedAt.getTime();
      if (age < (cached.complete ? FRESH_MS : RETRY_MS)) return toDto(cached);
    }
    const q = await songQuery(trackId);
    if (!q) return null;
    const info = await fetchSongInfo(trackId, q, cached, opts);
    await SongInfoModel.updateOne({ trackId }, info, { upsert: true });
    return toDto(info);
  })().finally(() => inFlight.delete(trackId));
  inFlight.set(trackId, job);
  return job;
}
