/**
 * The account-data export ("StreamingHistory_music_*.json") has no track ids,
 * only track and artist names. Before Spotify is searched, the names are
 * matched against the tracks Tunelore already stores, which costs nothing.
 */
import { Types } from "mongoose";

import { ArtistModel, InfosModel, TrackModel } from "../database/Models";

/** trackId of a pending play that still needs a Spotify search. */
export const SEARCH_PREFIX = "search:";

export function searchKey(trackName: string, artistName: string): string {
  return `${SEARCH_PREFIX}${artistName}\u0001${trackName}`;
}

export function isSearchKey(trackId: string): boolean {
  return trackId.startsWith(SEARCH_PREFIX);
}

const pairKey = (trackName: string, artistName: string) =>
  `${artistName}\u0001${trackName}`;

export type NameMatch = {
  trackId: string;
  /** Every stored version with these names; a play of any is a duplicate. */
  sameAs: string[];
};

/**
 * Stored tracks for exact track and artist names (the export uses Spotify's
 * own names). With several versions (album, single, remaster) the one the
 * user played most wins, so a play already recorded is found as duplicate.
 */
export async function matchByName(
  owner: string,
  pairs: { trackName: string; artistName: string }[],
): Promise<Map<string, NameMatch>> {
  const result = new Map<string, NameMatch>();
  if (pairs.length === 0) return result;

  const artistNames = [...new Set(pairs.map((p) => p.artistName))];
  const artists = await ArtistModel.find(
    { name: { $in: artistNames } },
    { id: 1, name: 1 },
  ).lean();
  const artistIdsByName = new Map<string, Set<string>>();
  for (const a of artists) {
    const ids = artistIdsByName.get(a.name) ?? new Set<string>();
    ids.add(a.id);
    artistIdsByName.set(a.name, ids);
  }
  if (artists.length === 0) return result;

  const trackNames = [...new Set(pairs.map((p) => p.trackName))];
  const tracks = await TrackModel.find(
    { name: { $in: trackNames }, artists: { $in: artists.map((a) => a.id) } },
    { id: 1, name: 1, artists: 1 },
  ).lean();

  const candidates = new Map<string, string[]>();
  for (const { trackName, artistName } of pairs) {
    const key = pairKey(trackName, artistName);
    if (candidates.has(key)) continue;
    const artistIds = artistIdsByName.get(artistName);
    if (!artistIds) continue;
    const ids = tracks
      .filter(
        (t) => t.name === trackName && t.artists.some((a) => artistIds.has(a)),
      )
      .map((t) => t.id);
    if (ids.length > 0) candidates.set(key, ids);
  }

  const allIds = [...candidates.values()].flat();
  const counts = new Map<string, number>(
    (
      await InfosModel.aggregate<{ _id: string; n: number }>([
        { $match: { owner: new Types.ObjectId(owner), id: { $in: allIds } } },
        { $group: { _id: "$id", n: { $sum: 1 } } },
      ])
    ).map((c) => [c._id, c.n]),
  );

  for (const [key, ids] of candidates) {
    const best = [...ids].sort(
      (a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0),
    )[0]!;
    result.set(key, { trackId: best, sameAs: ids });
  }
  return result;
}

export function findMatch(
  matches: Map<string, NameMatch>,
  trackName: string,
  artistName: string,
): NameMatch | undefined {
  return matches.get(pairKey(trackName, artistName));
}
