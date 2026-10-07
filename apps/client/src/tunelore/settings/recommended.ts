import type { UntrackedArtist } from "../types";

export type RecommendedArtist = { artistId: string; artistName: string };

/** Last build's recommended artists without the ignored ones. */
export function recommendedRows(
  list: RecommendedArtist[],
  ignoredIds: Set<string>,
): RecommendedArtist[] {
  return list.filter((a) => !ignoredIds.has(a.artistId));
}

/** The artist search query to send, or null while it is too short. */
export function searchableQuery(input: string): string | null {
  const q = input.trim().slice(0, 100);
  return q.length >= 2 ? q : null;
}

/** Ignored ids: the loaded list plus artists ignored on this page (shown even before the list loads). */
export function ignoredIdSet(
  loaded: readonly UntrackedArtist[] | null,
  justIgnored: Set<string>,
): Set<string> {
  return new Set([...(loaded ?? []).map((a) => a.artistId), ...justIgnored]);
}

export function spotifyArtistUrl(id: string): string {
  return `https://open.spotify.com/artist/${encodeURIComponent(id)}`;
}
