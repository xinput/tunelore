import type { Types } from "mongoose";

import {
  ArtistModel,
  InfosModel,
  TrackModel,
  UserModel,
} from "../../database/Models";
import type {
  SpotifyAlbumTrack,
  SpotifyAPI,
} from "../../tools/apis/spotifyApi";
import { logger } from "../../tools/logger";
import {
  ReleaseModel,
  WatchlistModel,
  releasesBy,
  type Release,
} from "../models";
import { getPlayCounts } from "../playCounts";
import { releaseDateEnd } from "../releases";
import { getSettings } from "../settings";
import { watchedIds } from "../watchlist";
import { artistKey, normalizeText, trackKey } from "./normalize";
import type { Seed } from "./similar";
import type { WeeklySource, WeeklyTrack } from "./types";

const DAY_MS = 86_400_000;

export type AlbumTracksApi = Pick<SpotifyAPI, "albumTracks">;
export type Played = { ids: Set<string>; keys: Set<string> };

const daysBefore = (now: Date, days: number) =>
  new Date(now.getTime() - days * DAY_MS);

/** YYYY-MM-DD in server local time, comparable with `Release.releaseDate`. */
function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

type TrackStat = { _id: string; count: number; last: Date };

/** Per-track play counts of the user since `since`; blacklisted plays excluded. */
function trackStats(userId: Types.ObjectId, since: Date): Promise<TrackStat[]> {
  return InfosModel.aggregate<TrackStat>([
    {
      $match: {
        owner: userId,
        played_at: { $gte: since },
        blacklistedBy: { $exists: false },
      },
    },
    {
      $group: { _id: "$id", count: { $sum: 1 }, last: { $max: "$played_at" } },
    },
    { $sort: { count: -1, last: -1 } },
  ]);
}

/** Title and primary artist name from the cached track and artist documents. */
async function trackMeta(
  ids: string[],
): Promise<Map<string, { title: string; artistName: string }>> {
  const tracks = await TrackModel.find(
    { id: { $in: ids } },
    { id: 1, name: 1, artists: 1 },
  ).lean();
  const artistIds = tracks.flatMap((t) => t.artists[0] ?? []);
  const artists = await ArtistModel.find(
    { id: { $in: artistIds } },
    { id: 1, name: 1 },
  ).lean();
  const names = new Map(artists.map((a) => [a.id, a.name]));
  const meta = new Map<string, { title: string; artistName: string }>();
  for (const t of tracks) {
    const artistName = t.artists[0] ? names.get(t.artists[0]) : undefined;
    if (t.name && artistName) {
      meta.set(t.id, { title: t.name, artistName });
    }
  }
  return meta;
}

async function toTracks(
  ids: string[],
  source: WeeklySource,
  limit: number,
): Promise<WeeklyTrack[]> {
  const meta = await trackMeta(ids);
  const result: WeeklyTrack[] = [];
  for (const id of ids) {
    if (result.length >= limit) break;
    const m = meta.get(id);
    if (m) {
      result.push({ id, uri: `spotify:track:${id}`, source, ...m });
    }
  }
  return result;
}

function fromAlbumTrack(
  track: SpotifyAlbumTrack,
  release: Release,
  source: WeeklySource,
): WeeklyTrack {
  return {
    id: track.id,
    uri: track.uri,
    artistName: track.artists[0]?.name ?? release.artistName,
    title: track.name,
    source,
  };
}

async function watchedReleases(
  userId: Types.ObjectId,
  since: Date,
): Promise<Release[]> {
  const watchlist = await WatchlistModel.findOne({ userId }).lean();
  if (!watchlist) {
    return [];
  }
  const day = localDay(since);
  // Year or year-month dates ("2026", "2026-12") of the since day's period sort
  // before it but may still be newer: count them by the period's last day.
  const partial = [day.slice(0, 4), day.slice(0, 7)].filter(
    (d) => releaseDateEnd(d) > day,
  );
  return ReleaseModel.find({
    ...releasesBy(watchedIds(watchlist)),
    // Exclusive: on a weekly build the day 7 days back was last build's day.
    $and: [
      {
        $or: [{ releaseDate: { $gt: day } }, { releaseDate: { $in: partial } }],
      },
    ],
  })
    .sort({ releaseDate: -1 })
    .lean();
}

async function albumTracksOrEmpty(
  spotify: AlbumTracksApi,
  release: Release,
): Promise<SpotifyAlbumTrack[]> {
  try {
    return await spotify.albumTracks(release.id);
  } catch (e) {
    logger.warn(`Tunelore weekly: tracks of release ${release.id} failed`, e);
    return [];
  }
}

/** How many tracks a single release contributes, when it has enough. */
const MIN_RELEASE_TRACKS = 3;
const MAX_RELEASE_TRACKS = 4;

/** Fisher-Yates, on a copy, with the injected random source. */
function shuffled<T>(list: T[], random: () => number): T[] {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    const atI = result[i] as T;
    result[i] = result[j] as T;
    result[j] = atI;
  }
  return result;
}

/**
 * 3 to 4 tracks of a release, in playlist order: the title track when the
 * release has one, then other tracks over 60 s at random, then short tracks
 * (intros, interludes) only if nothing longer is left. A release with fewer
 * tracks contributes all of them.
 */
export function pickReleaseTracks(
  release: { title: string },
  tracks: SpotifyAlbumTrack[],
  random: () => number,
): SpotifyAlbumTrack[] {
  const title = normalizeText(release.title);
  const titleTrack = tracks.find((t) => normalizeText(t.name) === title);
  const rest = tracks.filter((t) => t !== titleTrack);
  const wanted =
    MIN_RELEASE_TRACKS +
    Math.min(
      MAX_RELEASE_TRACKS - MIN_RELEASE_TRACKS,
      Math.floor(random() * (MAX_RELEASE_TRACKS - MIN_RELEASE_TRACKS + 1)),
    );
  return [
    ...(titleTrack ? [titleTrack] : []),
    ...shuffled(
      rest.filter((t) => t.duration_ms > 60_000),
      random,
    ),
    ...shuffled(
      rest.filter((t) => t.duration_ms <= 60_000),
      random,
    ),
  ].slice(0, wanted);
}

/**
 * Tracks of the watched releases of the last 7 days, round-robin: every
 * release contributes its first pick before any contributes a second, so a
 * cap smaller than the week's releases still represents them all.
 */
export async function releaseTracks(
  userId: Types.ObjectId,
  spotify: AlbumTracksApi,
  now: Date,
  limit: number,
  random: () => number,
): Promise<WeeklyTrack[]> {
  const queues: { release: Release; picks: SpotifyAlbumTrack[] }[] = [];
  for (const release of await watchedReleases(userId, daysBefore(now, 7))) {
    // Past `limit` releases the later ones cannot win a round-robin slot.
    if (queues.length >= limit) break;
    const picks = pickReleaseTracks(
      release,
      await albumTracksOrEmpty(spotify, release),
      random,
    );
    if (picks.length > 0) {
      queues.push({ release, picks });
    }
  }

  const result: WeeklyTrack[] = [];
  const rounds = Math.max(0, ...queues.map((q) => q.picks.length));
  for (let round = 0; round < rounds; round += 1) {
    for (const { release, picks } of queues) {
      if (result.length >= limit) return result;
      const track = picks[round];
      if (track) {
        result.push(fromAlbumTrack(track, release, "release"));
      }
    }
  }
  return result;
}

export async function topTracks(
  userId: Types.ObjectId,
  now: Date,
  limit: number,
): Promise<WeeklyTrack[]> {
  const stats = await trackStats(userId, daysBefore(now, 7));
  return toTracks(
    stats.map((s) => s._id),
    "top",
    limit,
  );
}

/** Most played primary artists of the window, with play counts. */
export async function topArtists(
  userId: Types.ObjectId,
  days: number,
  limit: number,
  now: Date,
): Promise<Seed[]> {
  const rows = await InfosModel.aggregate<{ _id: string; count: number }>([
    {
      $match: {
        owner: userId,
        played_at: { $gte: daysBefore(now, days) },
        blacklistedBy: { $exists: false },
      },
    },
    { $group: { _id: "$primaryArtistId", count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: limit },
  ]);
  const artists = await ArtistModel.find(
    { id: { $in: rows.map((r) => r._id) } },
    { id: 1, name: 1 },
  ).lean();
  const names = new Map(artists.map((a) => [a.id, a.name]));
  return rows.flatMap((r) => {
    const name = names.get(r._id);
    return name === undefined ? [] : [{ name, plays: r.count }];
  });
}

/**
 * Artist keys the user already knows well: plays at or above the Radar
 * threshold within its window, plus blacklisted artists.
 */
export async function knownArtistKeys(
  userId: Types.ObjectId,
  now: Date,
): Promise<Set<string>> {
  const { scope } = await getSettings(userId);
  const counts = await getPlayCounts(userId, scope.windowDays, now);
  const ids = [...counts.entries()]
    .filter(([, count]) => count >= scope.playThreshold)
    .map(([id]) => id);
  const user = await UserModel.findById(userId)
    .select({ "settings.blacklistedArtists": 1 })
    .lean();
  ids.push(...(user?.settings?.blacklistedArtists ?? []));
  const artists = await ArtistModel.find(
    { id: { $in: ids } },
    { name: 1 },
  ).lean();
  return new Set(artists.map((a) => artistKey(a.name)));
}

function playedIds(
  userId: Types.ObjectId,
  days: number,
  now: Date,
): Promise<string[]> {
  return InfosModel.distinct("id", {
    owner: userId,
    played_at: { $gte: daysBefore(now, days) },
  });
}

export async function playedSince(
  userId: Types.ObjectId,
  days: number,
  now: Date,
): Promise<Played> {
  const ids = await playedIds(userId, days, now);
  const meta = await trackMeta(ids);
  return {
    ids: new Set(ids),
    keys: new Set(
      [...meta.values()].map((m) => trackKey(m.artistName, m.title)),
    ),
  };
}

/**
 * Forgotten favourites (≥3 plays in 180 days, none in the last 30), then
 * never-played tracks of Radar releases from the last 90 days, at most 2 per
 * release.
 */
export async function fallbackTracks(
  userId: Types.ObjectId,
  spotify: AlbumTracksApi,
  now: Date,
  limit: number,
): Promise<WeeklyTrack[]> {
  const recentCutoff = daysBefore(now, 30);
  const favourites = (await trackStats(userId, daysBefore(now, 180)))
    .filter((s) => s.count >= 3 && s.last < recentCutoff)
    .map((s) => s._id);
  const result = await toTracks(favourites, "fallback", limit);
  if (result.length >= limit) {
    return result;
  }

  const played = new Set(await playedIds(userId, 3650, now));
  for (const release of await watchedReleases(userId, daysBefore(now, 90))) {
    if (result.length >= limit) break;
    const fresh = (await albumTracksOrEmpty(spotify, release))
      .filter((t) => !played.has(t.id))
      .slice(0, 2);
    for (const track of fresh) {
      if (result.length >= limit) break;
      result.push(fromAlbumTrack(track, release, "fallback"));
    }
  }
  return result;
}
