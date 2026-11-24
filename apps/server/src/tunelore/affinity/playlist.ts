import type { AffinityPlaylist } from "../models";
import {
  type StoredPlaylistApi,
  writeStoredPlaylist,
} from "../playlists/stored";
import cover from "./cover.jpg?inline";
import { setAffinityState } from "./store";

/** Bump when cover.jpg changes, so every playlist gets the new cover. */
export const AFFINITY_COVER_VERSION = 1;
const COVER_BASE64 = cover.slice(cover.indexOf(",") + 1);

export type AffinityPlaylistApi = StoredPlaylistApi;

/**
 * Writes the tracks to the stored affinity playlist through the shared
 * stored-playlist flow, as a private collaborative playlist. Returns the playlist id written to.
 */
export async function writeAffinityPlaylist(
  doc: AffinityPlaylist,
  spotify: AffinityPlaylistApi,
  uris: string[],
  name: string,
  description: string,
): Promise<string> {
  return writeStoredPlaylist(
    { playlistId: doc.playlistId, coverVersion: doc.coverVersion },
    // A new Spotify playlist makes the pasted invite link point elsewhere.
    (patch) =>
      setAffinityState(
        doc._id,
        patch.playlistId === undefined
          ? patch
          : { ...patch, inviteUrl: null, inviteSetAt: null },
      ),
    spotify,
    uris,
    {
      name,
      description,
      coverBase64: COVER_BASE64,
      coverVersion: AFFINITY_COVER_VERSION,
      logTag: "affinity",
      // Members join through the creator's Spotify invite link.
      collaborative: true,
    },
  );
}
