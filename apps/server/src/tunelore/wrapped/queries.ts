import type { Types } from "mongoose";

import { AlbumModel, ArtistModel, InfosModel } from "../../database/Models";
import {
  basicMatch,
  CREDIT_WEIGHT,
  creditedArtists,
  getGroupByDateProjection,
  PLAYED_MS,
} from "../../database/queries/statsTools";
import type { User } from "../../database/schemas/user";
import { userTimezone } from "./period";

const UNKNOWN = "Unknown";

export interface WrappedArtist {
  id: string;
  name: string;
  imageUrl: string | null;
  plays: number;
  ms: number;
}

export interface WrappedSong {
  id: string;
  name: string;
  artistId: string;
  artistName: string;
  imageUrl: string | null;
  plays: number;
  ms: number;
}

export interface WrappedFirstSong {
  id: string;
  name: string;
  artistName: string;
  imageUrl: string | null;
  playedAt: Date;
  /** Wall time in the user's timezone, "YYYY-MM-DD HH:mm". */
  local: string;
}

export interface WrappedGenres {
  distinct: number;
  top: { name: string; share: number }[];
}

export interface WrappedEra {
  decades: { label: string; share: number }[];
  averageYear: number;
  shareThisYear: number;
}

type Image = { url: string; width: number | null };

/** The smallest image of at least 300 px, else the largest, else null. */
export function pickImage(images: Image[] | undefined): string | null {
  if (!images?.length) {
    return null;
  }
  const sorted = [...images].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  return (
    sorted.find((i) => (i.width ?? 0) >= 300) ?? sorted[sorted.length - 1]!
  ).url;
}

const dateParts = (user: User) => getGroupByDateProjection(userTimezone(user));

/** Fills `size` buckets from rows keyed by a 1- or 0-based index. */
function buckets(
  rows: { _id: number; value: number }[],
  size: number,
  base: 0 | 1,
): number[] {
  const out = Array.from({ length: size }, () => 0);
  for (const r of rows) {
    out[r._id - base] = r.value;
  }
  return out;
}

export async function totals(
  user: User,
  start: Date,
  end: Date,
): Promise<{ plays: number; ms: number; monthMs: number[] }> {
  const rows: { _id: number; plays: number; ms: number }[] =
    await InfosModel.aggregate([
      ...basicMatch(user._id, start, end),
      { $project: { month: dateParts(user).month, msPlayed: PLAYED_MS } },
      {
        $group: {
          _id: "$month",
          plays: { $sum: 1 },
          ms: { $sum: "$msPlayed" },
        },
      },
    ]);
  return {
    plays: rows.reduce((s, r) => s + r.plays, 0),
    ms: rows.reduce((s, r) => s + r.ms, 0),
    monthMs: buckets(
      rows.map((r) => ({ _id: r._id, value: r.ms })),
      12,
      1,
    ),
  };
}

export async function topArtists(
  user: User,
  start: Date,
  end: Date,
  nb: number,
): Promise<WrappedArtist[]> {
  const rows = await InfosModel.aggregate([
    ...basicMatch(user._id, start, end),
    ...creditedArtists("artistId"),
    {
      $group: {
        _id: "$artistId",
        plays: { $sum: 1 },
        ms: { $sum: PLAYED_MS },
        // Featured credits rank lower; plays stay whole.
        score: { $sum: CREDIT_WEIGHT },
      },
    },
    { $sort: { score: -1, plays: -1, _id: 1 } },
    { $limit: nb },
    {
      $lookup: {
        from: "artists",
        localField: "_id",
        foreignField: "id",
        as: "artist",
      },
    },
    { $unwind: { path: "$artist", preserveNullAndEmptyArrays: true } },
  ]);
  return rows.map((r) => ({
    id: r._id,
    name: r.artist?.name ?? UNKNOWN,
    imageUrl: pickImage(r.artist?.images),
    plays: r.plays,
    ms: r.ms,
  }));
}

export async function topSongs(
  user: User,
  start: Date,
  end: Date,
  nb: number,
): Promise<WrappedSong[]> {
  const rows = await InfosModel.aggregate([
    ...basicMatch(user._id, start, end),
    {
      $group: {
        _id: "$id",
        plays: { $sum: 1 },
        ms: { $sum: PLAYED_MS },
        albumId: { $first: "$albumId" },
        artistId: { $first: "$primaryArtistId" },
      },
    },
    { $sort: { plays: -1, _id: 1 } },
    { $limit: nb },
    {
      $lookup: {
        from: "tracks",
        localField: "_id",
        foreignField: "id",
        as: "track",
      },
    },
    { $unwind: { path: "$track", preserveNullAndEmptyArrays: true } },
    {
      $lookup: {
        from: "albums",
        localField: "albumId",
        foreignField: "id",
        as: "album",
      },
    },
    { $unwind: { path: "$album", preserveNullAndEmptyArrays: true } },
    {
      $lookup: {
        from: "artists",
        localField: "artistId",
        foreignField: "id",
        as: "artist",
      },
    },
    { $unwind: { path: "$artist", preserveNullAndEmptyArrays: true } },
  ]);
  return rows.map((r) => ({
    id: r._id,
    name: r.track?.name ?? UNKNOWN,
    artistId: r.artistId,
    artistName: r.artist?.name ?? UNKNOWN,
    imageUrl: pickImage(r.album?.images),
    plays: r.plays,
    ms: r.ms,
  }));
}

/** The earliest play of the period. */
export async function firstSong(
  user: User,
  start: Date,
  end: Date,
): Promise<WrappedFirstSong | null> {
  const rows = await InfosModel.aggregate([
    ...basicMatch(user._id, start, end),
    { $sort: { played_at: 1 } },
    { $limit: 1 },
    {
      $addFields: {
        local: {
          $dateToString: {
            date: "$played_at",
            format: "%Y-%m-%d %H:%M",
            timezone: userTimezone(user),
          },
        },
      },
    },
    {
      $lookup: {
        from: "tracks",
        localField: "id",
        foreignField: "id",
        as: "track",
      },
    },
    { $unwind: { path: "$track", preserveNullAndEmptyArrays: true } },
    {
      $lookup: {
        from: "albums",
        localField: "albumId",
        foreignField: "id",
        as: "album",
      },
    },
    { $unwind: { path: "$album", preserveNullAndEmptyArrays: true } },
    {
      $lookup: {
        from: "artists",
        localField: "primaryArtistId",
        foreignField: "id",
        as: "artist",
      },
    },
    { $unwind: { path: "$artist", preserveNullAndEmptyArrays: true } },
  ]);
  const r = rows[0];
  if (!r) {
    return null;
  }
  return {
    id: r.id,
    name: r.track?.name ?? UNKNOWN,
    artistName: r.artist?.name ?? UNKNOWN,
    imageUrl: pickImage(r.album?.images),
    playedAt: r.played_at,
    local: r.local,
  };
}

/** Number of different tracks and albums played in the period. */
export async function distinctCounts(
  user: User,
  start: Date,
  end: Date,
): Promise<{ songs: number; albums: number }> {
  const rows: { songs: number; albums: number }[] = await InfosModel.aggregate([
    ...basicMatch(user._id, start, end),
    {
      $group: {
        _id: null,
        songs: { $addToSet: "$id" },
        albums: { $addToSet: "$albumId" },
      },
    },
    {
      $project: {
        _id: 0,
        songs: { $size: "$songs" },
        albums: { $size: "$albums" },
      },
    },
  ]);
  return rows[0] ?? { songs: 0, albums: 0 };
}

/** Month (1–12) with most plays of the artist; ties go to the earlier month. */
export async function peakMonthOf(
  user: User,
  start: Date,
  end: Date,
  artistId: string,
): Promise<number> {
  const [row] = await InfosModel.aggregate([
    ...basicMatch(user._id, start, end),
    { $match: { artistIds: artistId } },
    { $project: { month: dateParts(user).month } },
    { $group: { _id: "$month", plays: { $sum: 1 } } },
    { $sort: { plays: -1, _id: 1 } },
    { $limit: 1 },
  ]);
  return row?._id ?? 1;
}

export async function hours(
  user: User,
  start: Date,
  end: Date,
): Promise<{ hourMs: number[]; hourPlays: number[] }> {
  const rows: { _id: number; plays: number; ms: number }[] =
    await InfosModel.aggregate([
      ...basicMatch(user._id, start, end),
      { $project: { hour: dateParts(user).hour, msPlayed: PLAYED_MS } },
      {
        $group: { _id: "$hour", plays: { $sum: 1 }, ms: { $sum: "$msPlayed" } },
      },
    ]);
  return {
    hourMs: buckets(
      rows.map((r) => ({ _id: r._id, value: r.ms })),
      24,
      0,
    ),
    hourPlays: buckets(
      rows.map((r) => ({ _id: r._id, value: r.plays })),
      24,
      0,
    ),
  };
}

/**
 * Distinct artists of the period and, with `withNew`, the ones whose first
 * play ever falls in it. The best new find is the most played new artist.
 */
export async function discovery(
  user: User,
  start: Date,
  end: Date,
  withNew: boolean,
): Promise<{
  distinctArtists: number;
  newArtists: number | null;
  bestNewFind: {
    id: string;
    name: string;
    imageUrl: string | null;
    firstPlayedAt: Date;
    plays: number;
  } | null;
}> {
  const played: { _id: string; plays: number }[] = await InfosModel.aggregate([
    ...basicMatch(user._id, start, end),
    ...creditedArtists("artistId"),
    { $group: { _id: "$artistId", plays: { $sum: 1 } } },
  ]);
  if (!withNew) {
    return {
      distinctArtists: played.length,
      newArtists: null,
      bestNewFind: null,
    };
  }
  const firsts: { _id: string; first: Date }[] = await InfosModel.aggregate([
    {
      $match: {
        owner: user._id as Types.ObjectId,
        blacklistedBy: { $exists: false },
        artistIds: { $in: played.map((p) => p._id) },
        played_at: { $lt: end },
      },
    },
    ...creditedArtists("artistId"),
    { $match: { artistId: { $in: played.map((p) => p._id) } } },
    { $group: { _id: "$artistId", first: { $min: "$played_at" } } },
  ]);
  const firstOf = new Map(firsts.map((f) => [f._id, f.first]));
  const fresh = played
    .filter((p) => (firstOf.get(p._id)?.getTime() ?? 0) > start.getTime())
    .sort((a, b) => b.plays - a.plays || a._id.localeCompare(b._id));
  const best = fresh[0];
  if (!best) {
    return { distinctArtists: played.length, newArtists: 0, bestNewFind: null };
  }
  const artist = await ArtistModel.findOne({ id: best._id })
    .select({ name: 1, images: 1 })
    .lean();
  return {
    distinctArtists: played.length,
    newArtists: fresh.length,
    bestNewFind: {
      id: best._id,
      name: artist?.name ?? UNKNOWN,
      imageUrl: pickImage(artist?.images),
      firstPlayedAt: firstOf.get(best._id)!,
      plays: best.plays,
    },
  };
}

const DECADES = ["2020s", "2010s", "2000s", "1990s", "older"] as const;

function decadeOf(year: number): (typeof DECADES)[number] {
  if (year >= 2020) return "2020s";
  if (year >= 2010) return "2010s";
  if (year >= 2000) return "2000s";
  if (year >= 1990) return "1990s";
  return "older";
}

/**
 * Release decades of the plays, weighted by play count. Release years
 * before 1900 or after `year` are ignored (Spotify stores 0000 for some
 * albums). Null when no play has a usable year.
 */
export async function era(
  user: User,
  start: Date,
  end: Date,
  year: number,
): Promise<WrappedEra | null> {
  const perAlbum: { _id: string; plays: number }[] = await InfosModel.aggregate(
    [
      ...basicMatch(user._id, start, end),
      { $group: { _id: "$albumId", plays: { $sum: 1 } } },
    ],
  );
  const albums = await AlbumModel.find({
    id: { $in: perAlbum.map((a) => a._id) },
  })
    .select({ id: 1, release_date: 1 })
    .lean();
  const releaseYear = new Map(
    albums.map((a) => [a.id, Number((a.release_date ?? "").split("-")[0])]),
  );
  let total = 0;
  let yearSum = 0;
  let thisYear = 0;
  const perDecade = new Map<string, number>();
  for (const a of perAlbum) {
    const y = releaseYear.get(a._id);
    if (!y || !Number.isInteger(y) || y < 1900 || y > year) {
      continue;
    }
    total += a.plays;
    yearSum += y * a.plays;
    if (y === year) {
      thisYear += a.plays;
    }
    const d = decadeOf(y);
    perDecade.set(d, (perDecade.get(d) ?? 0) + a.plays);
  }
  if (total === 0) {
    return null;
  }
  return {
    decades: DECADES.filter((d) => perDecade.has(d)).map((d) => ({
      label: d,
      share: perDecade.get(d)! / total,
    })),
    averageYear: Math.round(yearSum / total),
    shareThisYear: thisYear / total,
  };
}

const MIN_GENRE_COVERAGE = 0.5;
const TOP_GENRES = 5;

/**
 * Genre shares of the period. Each credited artist's CREDIT_WEIGHT is split
 * evenly over its genres; artists without genres are left out. Null when
 * fewer than half of the plays have a credited artist with genres.
 */
export async function genres(
  user: User,
  start: Date,
  end: Date,
): Promise<WrappedGenres | null> {
  const weights: { _id: string; weight: number }[] = await InfosModel.aggregate(
    [
      ...basicMatch(user._id, start, end),
      ...creditedArtists("artistId"),
      { $group: { _id: "$artistId", weight: { $sum: CREDIT_WEIGHT } } },
    ],
  );
  const artists = await ArtistModel.find({
    id: { $in: weights.map((w) => w._id) },
    "genres.0": { $exists: true },
  })
    .select({ id: 1, genres: 1 })
    .lean();
  if (artists.length === 0) {
    return null;
  }
  const withGenres = new Map(artists.map((a) => [a.id, a.genres]));
  const [covered] = await InfosModel.aggregate([
    ...basicMatch(user._id, start, end),
    ...creditedArtists("artistId"),
    { $match: { artistId: { $in: [...withGenres.keys()] } } },
    { $group: { _id: "$_id" } },
    { $count: "plays" },
  ]);
  const { plays } = await totals(user, start, end);
  if (!covered || covered.plays / plays < MIN_GENRE_COVERAGE) {
    return null;
  }
  const perGenre = new Map<string, number>();
  let sum = 0;
  for (const w of weights) {
    const list = withGenres.get(w._id);
    if (!list?.length) {
      continue;
    }
    for (const g of list) {
      perGenre.set(g, (perGenre.get(g) ?? 0) + w.weight / list.length);
    }
    sum += w.weight;
  }
  const ranked = [...perGenre]
    .filter(([, weight]) => weight > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return {
    distinct: ranked.length,
    top: ranked
      .slice(0, TOP_GENRES)
      .map(([name, weight]) => ({ name, share: weight / sum })),
  };
}
