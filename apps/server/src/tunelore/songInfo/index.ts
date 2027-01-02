import { AlbumModel, ArtistModel, TrackModel } from "../../database/Models";
import { logger } from "../../tools/logger";
import { getTuneloreEnv } from "../env";
import { SongInfoModel, type SongInfoCheck, type TlSongInfo } from "../models";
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
  credits: TlSongInfo["credits"];
  about: TlSongInfo["about"];
  musicbrainzUrl: string | null;
};

export type SongLyricsDto = {
  lyrics: { plain: string; synced: boolean; instrumental: boolean } | null;
  /** The lookup failed, so missing lyrics do not mean the song has none. */
  failed: boolean;
};

type Opts = { sleep?: Sleep; now?: () => Date };
type SongDetails = Pick<TlSongInfo, "credits" | "about" | "mbid">;

const nowOf = (opts: Opts) => (opts.now ?? (() => new Date()))();

function toInfoDto(info: SongDetails): SongInfoDto {
  return {
    credits: info.credits,
    about: info.about,
    musicbrainzUrl: info.mbid
      ? `https://musicbrainz.org/recording/${info.mbid}`
      : null,
  };
}

function toLyricsDto(
  lyrics: TlSongInfo["lyrics"],
  check: SongInfoCheck,
): SongLyricsDto {
  return {
    lyrics: lyrics && {
      plain: lyrics.plain,
      synced: Boolean(lyrics.synced),
      instrumental: lyrics.instrumental,
    },
    failed: !check.ok && !lyrics,
  };
}

function isFresh(check: SongInfoCheck, now: Date): boolean {
  const age = now.getTime() - check.at.getTime();
  return age < (check.ok ? FRESH_MS : RETRY_MS);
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
 * Credits and background, each source asked once. A source that fails keeps
 * the value cached before (if any) and makes the result not ok, so it is
 * retried later.
 */
async function fetchDetails(
  trackId: string,
  q: SongQuery,
  previous: SongDetails | null,
  opts: Opts,
): Promise<SongDetails & { ok: boolean }> {
  let ok = true;
  const attempt = async <T>(what: string, fn: () => Promise<T>, old: T) => {
    try {
      return await fn();
    } catch (e) {
      ok = false;
      logger.warn(`[songInfo] ${what} failed for ${trackId}: ${e}`);
      return old;
    }
  };

  const song = await attempt(
    "MusicBrainz",
    () => findSong(q, { sleep: opts.sleep }),
    undefined,
  );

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
    credits:
      song === undefined ? (previous?.credits ?? []) : (song?.credits ?? []),
    about,
    mbid: song === undefined ? (previous?.mbid ?? null) : (song?.mbid ?? null),
    ok,
  };
}

/** Requests for the same track share one running lookup. */
function shared<T>(lookup: (trackId: string, opts: Opts) => Promise<T>) {
  const inFlight = new Map<string, Promise<T>>();
  return (trackId: string, opts: Opts = {}): Promise<T> => {
    const running = inFlight.get(trackId);
    if (running) return running;
    const job = lookup(trackId, opts).finally(() => inFlight.delete(trackId));
    inFlight.set(trackId, job);
    return job;
  };
}

/**
 * Credits and background of a stored track, from the cache while it is fresh.
 * Null for a track Tunelore does not know.
 */
export const getSongInfo = shared(
  async (trackId, opts): Promise<SongInfoDto | null> => {
    const now = nowOf(opts);
    const cached = await SongInfoModel.findOne({ trackId }).lean();
    // An entry without a check predates the stricter matching: not trusted.
    const previous = cached?.detailsCheck ? cached : null;
    if (previous && isFresh(previous.detailsCheck!, now)) {
      return toInfoDto(previous);
    }
    const q = await songQuery(trackId);
    if (!q) return null;
    const { ok, ...details } = await fetchDetails(trackId, q, previous, opts);
    await SongInfoModel.updateOne(
      { trackId },
      { $set: { ...details, detailsCheck: { at: now, ok } } },
      { upsert: true },
    );
    return toInfoDto(details);
  },
);

/**
 * Lyrics of a stored track, cached like getSongInfo. Separate from it, so
 * they do not wait for the slow MusicBrainz lookup.
 */
export const getSongLyrics = shared(
  async (trackId, opts): Promise<SongLyricsDto | null> => {
    const now = nowOf(opts);
    const cached = await SongInfoModel.findOne({ trackId }).lean();
    const previous = cached?.lyricsCheck ? cached : null;
    if (previous && isFresh(previous.lyricsCheck!, now)) {
      return toLyricsDto(previous.lyrics, previous.lyricsCheck!);
    }
    const q = await songQuery(trackId);
    if (!q) return null;
    let lyrics = previous?.lyrics ?? null;
    const check: SongInfoCheck = { at: now, ok: true };
    try {
      lyrics = await findLyrics(q, opts);
    } catch (e) {
      check.ok = false;
      logger.warn(`[songInfo] lyrics failed for ${trackId}: ${e}`);
    }
    await SongInfoModel.updateOne(
      { trackId },
      { $set: { lyrics, lyricsCheck: check } },
      { upsert: true },
    );
    return toLyricsDto(lyrics, check);
  },
);
