import { HttpError } from "../../tools/apis/queueHttpClient";
import type { SpotifyAPI } from "../../tools/apis/spotifyApi";
import { logger } from "../../tools/logger";

/** Spotify's limit for one replace request. */
const REPLACE_LIMIT = 100;

export type StoredPlaylistApi = Pick<
  SpotifyAPI,
  | "createPrivatePlaylist"
  | "replacePlaylist"
  | "addTracksToPlaylist"
  | "setPlaylistDetails"
  | "setPlaylistCover"
  | "saveToLibrary"
>;

export interface StoredPlaylistState {
  playlistId: string | null;
  coverVersion: number | null;
}

export interface StoredPlaylistOptions {
  name: string;
  description: string;
  /** Base64 JPEG without the data URL prefix. */
  coverBase64: string;
  coverVersion: number;
  /** Feature name in log messages, for example "affinity". */
  logTag: string;
  /**
   * Keep the playlist collaborative (and private), so other people can join
   * it through Spotify's "Invite collaborators" link. Set on every write.
   */
  collaborative?: boolean;
}

type SaveState = (patch: Partial<StoredPlaylistState>) => Promise<void>;

async function createPlaylist(
  spotify: StoredPlaylistApi,
  saveState: SaveState,
  opts: StoredPlaylistOptions,
): Promise<string> {
  const playlistId = await spotify.createPrivatePlaylist(opts.name);
  // A new playlist has no cover yet.
  await saveState({ playlistId, coverVersion: null });
  // Spotify does not always add a playlist created through the API to the
  // library. A failure is logged only; the tracks are written anyway.
  try {
    await spotify.saveToLibrary([`spotify:playlist:${playlistId}`]);
  } catch (e) {
    logger.warn(
      `Tunelore ${opts.logTag}: saving playlist to library failed`,
      e,
    );
  }
  return playlistId;
}

async function replaceTracks(
  spotify: StoredPlaylistApi,
  playlistId: string,
  uris: string[],
): Promise<void> {
  await spotify.replacePlaylist(playlistId, uris.slice(0, REPLACE_LIMIT));
  if (uris.length > REPLACE_LIMIT) {
    await spotify.addTracksToPlaylist(playlistId, uris.slice(REPLACE_LIMIT));
  }
}

/**
 * Writes the tracks to a playlist whose id Tunelore stores, like the weekly
 * playlist: the stored id is used as is, and a new private playlist is
 * created when none is stored or Spotify answers 404. Name and description
 * are set on every write. A failed cover upload is logged and retried on the
 * next write. Returns the playlist id written to.
 */
export async function writeStoredPlaylist(
  state: StoredPlaylistState,
  saveState: SaveState,
  spotify: StoredPlaylistApi,
  uris: string[],
  opts: StoredPlaylistOptions,
): Promise<string> {
  let playlistId =
    state.playlistId ?? (await createPlaylist(spotify, saveState, opts));
  let coverVersion = state.playlistId ? state.coverVersion : null;
  try {
    await replaceTracks(spotify, playlistId, uris);
  } catch (e) {
    if (
      state.playlistId === null ||
      !(e instanceof HttpError && e.status === 404)
    ) {
      throw e;
    }
    playlistId = await createPlaylist(spotify, saveState, opts);
    coverVersion = null;
    await replaceTracks(spotify, playlistId, uris);
  }
  await spotify.setPlaylistDetails(playlistId, {
    name: opts.name,
    description: opts.description,
    ...(opts.collaborative && { public: false, collaborative: true }),
  });
  if (coverVersion !== opts.coverVersion) {
    try {
      await spotify.setPlaylistCover(playlistId, opts.coverBase64);
      await saveState({ coverVersion: opts.coverVersion });
    } catch (e) {
      logger.warn(`Tunelore ${opts.logTag}: cover upload failed`, e);
    }
  }
  return playlistId;
}
