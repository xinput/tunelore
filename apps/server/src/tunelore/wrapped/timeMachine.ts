import type { Types } from "mongoose";

import { InfosModel } from "../../database/Models";
import {
  basicMatch,
  creditedArtists,
  getGroupByDateProjection,
  PLAYED_MS,
} from "../../database/queries/statsTools";
import type { User } from "../../database/schemas/user";
import { getWrappedYear } from "./cache";
import { userTimezone, yearRange, yearsWithPlays } from "./period";
import { NoPlaysError, type WrappedYear } from "./types";

const MAX_YEARS = 10;
const FOUND_PLAYS = 500;
const LOOP_MS = 60_000_000;
const ALBUM_PLAYS = 100;
const STILL_PLAYING_PLAYS = 5;
const FADED_MS = 3_600_000;

export type TimeMachineFact =
  | { kind: "found"; artistName: string; playsSince: number }
  | { kind: "peakYear"; artistName: string; ms: number }
  | { kind: "loop"; songName: string; artistName: string; ms: number }
  | { kind: "album"; albumName: string; artistName: string; plays: number }
  | { kind: "stillPlaying"; songName: string; playsNow: number }
  | { kind: "faded"; artistName: string; msNow: number }
  | { kind: "minutes" };

export interface TimeMachineYear {
  year: number;
  topArtist: { name: string; imageUrl: string | null };
  topSong: { name: string; artistName: string; imageUrl: string | null } | null;
  ms: number;
  fact: TimeMachineFact;
}

/** What `pickYearFact` needs to know about one earlier year. */
export interface YearFactInput {
  topArtist: { name: string; ms: number };
  topSong: { name: string; artistName: string; ms: number } | null;
  topAlbum: { name: string; artistName: string; plays: number } | null;
  bestNewFind: { name: string } | null;
  /** Plays of the best new find from that year to the story year. */
  foundPlaysSince: number | null;
  /** That year was the top artist's year with the most minutes ever. */
  topArtistPeak: boolean;
  /** Plays of the top song in the story year. */
  topSongPlaysNow: number;
  /** Minutes (ms) of the top artist in the story year. */
  topArtistMsNow: number;
}

/**
 * The first fact that applies, in spec order, skipping `previousKind` (the
 * kind of the next newer year) so neighbouring slides differ.
 */
export function pickYearFact(
  c: YearFactInput,
  previousKind: TimeMachineFact["kind"] | null,
): TimeMachineFact {
  const candidates: (() => TimeMachineFact | null)[] = [
    () =>
      c.bestNewFind && (c.foundPlaysSince ?? 0) >= FOUND_PLAYS
        ? {
            kind: "found",
            artistName: c.bestNewFind.name,
            playsSince: c.foundPlaysSince!,
          }
        : null,
    () =>
      c.topArtistPeak
        ? { kind: "peakYear", artistName: c.topArtist.name, ms: c.topArtist.ms }
        : null,
    () =>
      c.topSong && c.topSong.ms >= LOOP_MS
        ? {
            kind: "loop",
            songName: c.topSong.name,
            artistName: c.topSong.artistName,
            ms: c.topSong.ms,
          }
        : null,
    () =>
      c.topAlbum && c.topAlbum.plays >= ALBUM_PLAYS
        ? {
            kind: "album",
            albumName: c.topAlbum.name,
            artistName: c.topAlbum.artistName,
            plays: c.topAlbum.plays,
          }
        : null,
    () =>
      c.topSong && c.topSongPlaysNow >= STILL_PLAYING_PLAYS
        ? {
            kind: "stillPlaying",
            songName: c.topSong.name,
            playsNow: c.topSongPlaysNow,
          }
        : null,
    () =>
      c.topArtistMsNow < FADED_MS
        ? {
            kind: "faded",
            artistName: c.topArtist.name,
            msNow: c.topArtistMsNow,
          }
        : null,
  ];
  for (const candidate of candidates) {
    const fact = candidate();
    if (fact && fact.kind !== previousKind) {
      return fact;
    }
  }
  return { kind: "minutes" };
}

interface ArtistYear {
  plays: number;
  ms: number;
}

/** Plays and minutes per candidate artist per local year, all history. */
async function artistYears(
  user: User,
  artistIds: string[],
  tz: string,
): Promise<Map<string, Map<number, ArtistYear>>> {
  const rows: {
    _id: { artist: string; year: number };
    plays: number;
    ms: number;
  }[] = await InfosModel.aggregate([
    {
      $match: {
        owner: user._id as Types.ObjectId,
        blacklistedBy: { $exists: false },
        $or: [
          { artistIds: { $in: artistIds } },
          { primaryArtistId: { $in: artistIds } },
        ],
      },
    },
    ...creditedArtists("artistId"),
    { $match: { artistId: { $in: artistIds } } },
    {
      $group: {
        _id: { artist: "$artistId", year: getGroupByDateProjection(tz).year },
        plays: { $sum: 1 },
        ms: { $sum: PLAYED_MS },
      },
    },
  ]);
  const out = new Map<string, Map<number, ArtistYear>>();
  for (const r of rows) {
    const years = out.get(r._id.artist) ?? new Map<number, ArtistYear>();
    years.set(r._id.year, { plays: r.plays, ms: r.ms });
    out.set(r._id.artist, years);
  }
  return out;
}

/** Plays per candidate track within the story year. */
async function songPlays(
  user: User,
  trackIds: string[],
  start: Date,
  end: Date,
): Promise<Map<string, number>> {
  const rows: { _id: string; plays: number }[] = await InfosModel.aggregate([
    ...basicMatch(user._id, start, end),
    { $match: { id: { $in: trackIds } } },
    { $group: { _id: "$id", plays: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [r._id, r.plays]));
}

/**
 * The earlier years (newest first, at most 10) as time-machine slides, each
 * with one fact. Missing years are built one at a time to keep DB load flat.
 */
export async function getTimeMachine(
  user: User,
  year: number,
  now = new Date(),
): Promise<TimeMachineYear[]> {
  const tz = userTimezone(user);
  const earlier = (await yearsWithPlays(user, now))
    .filter((y) => y < year)
    .slice(0, MAX_YEARS);
  const loaded: WrappedYear[] = [];
  for (const y of earlier) {
    try {
      loaded.push(await getWrappedYear(user, y, now));
    } catch (e) {
      if (!(e instanceof NoPlaysError)) {
        throw e;
      }
    }
  }
  const withArtist = loaded.filter((w) => w.topArtists[0]);
  if (withArtist.length === 0) {
    return [];
  }
  const artistIds = [
    ...new Set(
      withArtist.flatMap((w) =>
        [w.topArtists[0]!.id, w.bestNewFind?.id].filter(
          (id): id is string => !!id,
        ),
      ),
    ),
  ];
  const trackIds = [
    ...new Set(withArtist.flatMap((w) => w.topSongs[0]?.id ?? [])),
  ];
  const { start, end } = yearRange(year, tz, now);
  const [perArtist, nowPlays] = await Promise.all([
    artistYears(user, artistIds, tz),
    songPlays(user, trackIds, start, end),
  ]);

  const years: TimeMachineYear[] = [];
  let previousKind: TimeMachineFact["kind"] | null = null;
  for (const w of withArtist) {
    const artist = w.topArtists[0]!;
    const song = w.topSongs[0] ?? null;
    const album = w.topAlbums[0] ?? null;
    const find = w.bestNewFind;
    const artistRows = perArtist.get(artist.id);
    const thisYear = artistRows?.get(w.year)?.ms ?? 0;
    const peak = [...(artistRows?.values() ?? [])].every(
      (r) => thisYear >= r.ms,
    );
    let foundPlaysSince: number | null = null;
    if (find) {
      foundPlaysSince = 0;
      for (const [y, r] of perArtist.get(find.id) ?? []) {
        if (y >= w.year && y <= year) {
          foundPlaysSince += r.plays;
        }
      }
    }
    const fact = pickYearFact(
      {
        topArtist: { name: artist.name, ms: artist.ms },
        topSong: song && {
          name: song.name,
          artistName: song.artistName,
          ms: song.ms,
        },
        topAlbum: album && {
          name: album.name,
          artistName: album.artistName,
          plays: album.plays,
        },
        bestNewFind: find && { name: find.name },
        foundPlaysSince,
        topArtistPeak: peak,
        topSongPlaysNow: song ? (nowPlays.get(song.id) ?? 0) : 0,
        topArtistMsNow: artistRows?.get(year)?.ms ?? 0,
      },
      previousKind,
    );
    previousKind = fact.kind;
    years.push({
      year: w.year,
      topArtist: { name: artist.name, imageUrl: artist.imageUrl },
      topSong: song && {
        name: song.name,
        artistName: song.artistName,
        imageUrl: song.imageUrl,
      },
      ms: w.totalMs,
      fact,
    });
  }
  return years;
}
