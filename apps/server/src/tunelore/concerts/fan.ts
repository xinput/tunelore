/**
 * The user's listening history with an act on a concert's bill, for the
 * "First play" share card. Lineups only carry names and their headliner flags
 * are unreliable, so the act is the one on the bill the user played most.
 */
import type { Types } from "mongoose";

import { ArtistModel, InfosModel, TrackModel } from "../../database/Models";
import { liveForArtist, nameKey } from "./live";
import type { ConcertEvent } from "./types";

/** Fewer plays than this make no story worth sharing. */
export const MIN_FAN_PLAYS = 5;

export type FanStats = {
  artist: string;
  plays: number;
  /** Concerts of the act the user already went to. */
  seenLive: number;
  firstPlay: { date: string; track: string };
  topTrack: { name: string; plays: number };
};

/** Spotify artists named like an act on the bill, ignoring case and accents. */
async function billArtists(
  event: Pick<ConcertEvent, "artists">,
): Promise<{ id: string; name: string }[]> {
  const names = event.artists.map((a) => a.name).filter(Boolean);
  if (names.length === 0) return [];
  const keys = new Set(names.map(nameKey));
  const found = await ArtistModel.find(
    { name: { $in: names } },
    { id: 1, name: 1 },
  ).collation({ locale: "en", strength: 1 });
  return found
    .filter((a) => keys.has(nameKey(a.name)))
    .map((a) => ({ id: a.id, name: a.name }));
}

export type BillFavourite = { id: string; name: string; plays: number };

/** The act on the bill with the most plays, or null below MIN_FAN_PLAYS. */
export async function billFavourite(
  userId: Types.ObjectId,
  event: Pick<ConcertEvent, "artists">,
): Promise<BillFavourite | null> {
  const artists = await billArtists(event);
  if (artists.length === 0) return null;
  const counts: { _id: string; plays: number }[] = await InfosModel.aggregate([
    {
      $match: {
        owner: userId,
        primaryArtistId: { $in: artists.map((a) => a.id) },
      },
    },
    { $group: { _id: "$primaryArtistId", plays: { $sum: 1 } } },
    { $sort: { plays: -1, _id: 1 } },
    { $limit: 1 },
  ]);
  const best = counts[0];
  if (!best || best.plays < MIN_FAN_PLAYS) return null;
  const name = artists.find((a) => a.id === best._id)!.name;
  return { id: best._id, name, plays: best.plays };
}

export async function fanStats(
  userId: Types.ObjectId,
  event: Pick<ConcertEvent, "artists">,
): Promise<FanStats | null> {
  const best = await billFavourite(userId, event);
  if (!best) return null;
  const match = { owner: userId, primaryArtistId: best.id };

  const first = await InfosModel.findOne(match, { id: 1, played_at: 1 }).sort({
    played_at: 1,
  });
  const [top]: { _id: string; plays: number }[] = await InfosModel.aggregate([
    { $match: match },
    { $group: { _id: "$id", plays: { $sum: 1 } } },
    { $sort: { plays: -1, _id: 1 } },
    { $limit: 1 },
  ]);
  if (!first || !top) return null;
  const tracks = await TrackModel.find(
    { id: { $in: [first.id, top._id] } },
    { id: 1, name: 1 },
  );
  const trackName = (id: string) => tracks.find((t) => t.id === id)?.name;
  const firstName = trackName(first.id);
  const topName = trackName(top._id);
  if (!firstName || !topName) return null;

  return {
    artist: best.name,
    plays: best.plays,
    seenLive: (await liveForArtist(userId, best.name)).count,
    firstPlay: { date: first.played_at.toISOString(), track: firstName },
    topTrack: { name: topName, plays: top.plays },
  };
}
