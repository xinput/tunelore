import { AlbumModel, InfosModel, TrackModel } from "../../database/Models";
import {
  basicMatch,
  creditedArtists,
  PLAYED_MS,
} from "../../database/queries/statsTools";
import type { User } from "../../database/schemas/user";
import { userTimezone } from "./period";
import { pickImage } from "./queries";

const UNKNOWN = "Unknown";
const ALBUM_DAYS_FACT = 30;

export interface WrappedAlbum {
  id: string;
  name: string;
  artistName: string;
  imageUrl: string | null;
  plays: number;
  ms: number;
  days: number;
  /** Only the #1 album has one. */
  fact: { kind: "days"; days: number } | { kind: "minutes"; ms: number } | null;
}

export interface WrappedArtistCard {
  id: string;
  firstPlayedAt: Date;
  /** "YYYY-MM-DD" of the first play in the user's timezone. */
  firstPlayedLocal: string;
  days: number;
  songs: number;
  ms: number;
  share: number;
  topSong: { name: string; imageUrl: string | null } | null;
}

const localDate = (user: User) => ({
  $dateToString: {
    format: "%Y-%m-%d",
    date: "$played_at",
    timezone: userTimezone(user),
  },
});

export async function topAlbums(
  user: User,
  start: Date,
  end: Date,
  nb: number,
): Promise<WrappedAlbum[]> {
  const rows = await InfosModel.aggregate([
    ...basicMatch(user._id, start, end),
    {
      $group: {
        _id: "$albumId",
        plays: { $sum: 1 },
        ms: { $sum: PLAYED_MS },
        dates: { $addToSet: localDate(user) },
      },
    },
    { $sort: { plays: -1, _id: 1 } },
    { $limit: nb },
    {
      $lookup: {
        from: "albums",
        localField: "_id",
        foreignField: "id",
        as: "album",
      },
    },
    { $unwind: { path: "$album", preserveNullAndEmptyArrays: true } },
    {
      $lookup: {
        from: "artists",
        localField: "album.artists",
        foreignField: "id",
        as: "artistDocs",
      },
    },
  ]);
  return rows.map((r, i) => {
    const days: number = r.dates.length;
    // $lookup on an array does not keep its order: pick the first credit.
    const primary = r.album?.artists?.[0];
    const artist = r.artistDocs.find((a: { id: string }) => a.id === primary);
    let fact: WrappedAlbum["fact"] = null;
    if (i === 0) {
      fact =
        days >= ALBUM_DAYS_FACT
          ? { kind: "days", days }
          : { kind: "minutes", ms: r.ms };
    }
    return {
      id: r._id,
      name: r.album?.name ?? UNKNOWN,
      artistName: artist?.name ?? UNKNOWN,
      imageUrl: pickImage(r.album?.images),
      plays: r.plays,
      ms: r.ms,
      days,
      fact,
    };
  });
}

/** Cards for the given artists, credited plays included, in input order. */
export async function artistCards(
  user: User,
  start: Date,
  end: Date,
  artistIds: string[],
  totalMs: number,
): Promise<WrappedArtistCard[]> {
  if (artistIds.length === 0) {
    return [];
  }
  const rows: {
    _id: { artistId: string; id: string };
    plays: number;
    ms: number;
    albumId: string;
    dates: string[];
    firstAt: Date;
  }[] = await InfosModel.aggregate([
    ...basicMatch(user._id, start, end),
    ...creditedArtists("artistId"),
    { $match: { artistId: { $in: artistIds } } },
    {
      $group: {
        _id: { artistId: "$artistId", id: "$id" },
        plays: { $sum: 1 },
        ms: { $sum: PLAYED_MS },
        albumId: { $first: "$albumId" },
        dates: { $addToSet: localDate(user) },
        firstAt: { $min: "$played_at" },
      },
    },
  ]);

  const byArtist = new Map<string, typeof rows>();
  for (const r of rows) {
    byArtist.set(r._id.artistId, [...(byArtist.get(r._id.artistId) ?? []), r]);
  }
  const tops = new Map<string, (typeof rows)[number]>();
  for (const [artistId, tracks] of byArtist) {
    tops.set(
      artistId,
      tracks.reduce((best, t) =>
        t.plays > best.plays ||
        (t.plays === best.plays && t._id.id < best._id.id)
          ? t
          : best,
      ),
    );
  }
  const topList = [...tops.values()];
  const [trackDocs, albumDocs] = await Promise.all([
    TrackModel.find({ id: { $in: topList.map((t) => t._id.id) } }).lean(),
    AlbumModel.find({ id: { $in: topList.map((t) => t.albumId) } }).lean(),
  ]);

  return artistIds.flatMap((id) => {
    const tracks = byArtist.get(id);
    const top = tops.get(id);
    if (!tracks || !top) {
      return [];
    }
    const ms = tracks.reduce((s, t) => s + t.ms, 0);
    const track = trackDocs.find((t) => t.id === top._id.id);
    const album = albumDocs.find((a) => a.id === top.albumId);
    return [
      {
        id,
        firstPlayedAt: new Date(
          Math.min(...tracks.map((t) => t.firstAt.getTime())),
        ),
        firstPlayedLocal: tracks.flatMap((t) => t.dates).sort()[0]!,
        days: new Set(tracks.flatMap((t) => t.dates)).size,
        songs: tracks.length,
        ms,
        share: totalMs > 0 ? ms / totalMs : 0,
        topSong: {
          name: track?.name ?? UNKNOWN,
          imageUrl: pickImage(album?.images),
        },
      },
    ];
  });
}
