import { Types } from "mongoose";

import { getUserFromField, storeInUser } from "../../database";
import { SpotifyAlbum } from "../../database/schemas/album";
import { SpotifyArtist } from "../../database/schemas/artist";
import { SpotifyTrack } from "../../database/schemas/track";
import { logger } from "../logger";
import { chunk } from "../misc";
import { spotifyProvider } from "../oauth/Provider";
import { HttpError, isBulkImport } from "./queueHttpClient";

export interface SpotifyMe {
  id: string;
  display_name: string;
  // Tunelore: the profile pictures, for avatars.
  images?: { url: string; width: number | null; height: number | null }[];
}

interface SpotifyPlaylist {
  id: string;
  name: string;
  owner: { id: string };
}

// Tunelore
export interface SpotifyAlbumItem {
  id: string;
  name: string;
  album_type: "album" | "single" | "compilation";
  total_tracks: number;
  release_date: string;
  uri: string;
  external_urls: { spotify: string };
  images: { url: string }[];
  artists: { id: string; name: string }[];
}

export interface SpotifyAlbumTrack {
  id: string;
  name: string;
  duration_ms: number;
  uri: string;
  artists: { id: string; name: string }[];
}

export interface SpotifySearchTrack {
  id: string;
  name: string;
  uri: string;
  artists: { id: string; name: string }[];
}

// Tunelore
export interface SpotifyArtistHit {
  id: string;
  name: string;
  /** Smallest artist image, if any. */
  image: string | null;
}

/**
 * Spotify refuses this user's login, or there is none: trying again does not
 * help until the user logs in again.
 */
export class SpotifyLoginError extends Error {}

/** Whether a call failed because of the user's login, not the request. */
export function isLoginError(e: unknown): boolean {
  return (
    e instanceof SpotifyLoginError ||
    (e instanceof HttpError && (e.status === 401 || e.status === 403))
  );
}

export class SpotifyAPI {
  constructor(private readonly userId: string) {}

  private async checkToken() {
    const user = await getUserFromField(
      "_id",
      new Types.ObjectId(this.userId),
      true,
    );
    let access: string | null | undefined = user?.accessToken;
    if (!user) {
      throw new SpotifyLoginError("User not found");
    }
    if (!user.spotifyId) {
      throw new SpotifyLoginError("User has no spotify id");
    }
    // Refresh the token if it expires in less than two minutes (1000ms * 120)
    if (Date.now() > user.expiresIn - 1000 * 120) {
      const token = user.refreshToken;
      if (!token) {
        throw new SpotifyLoginError("User has no refresh token");
      }
      const infos = await spotifyProvider.refresh(token).catch((e) => {
        // 400 invalid_grant: the user removed the app or changed the password
        if (e instanceof HttpError && (e.status === 400 || e.status === 401)) {
          throw new SpotifyLoginError("Spotify refused the refresh token", {
            cause: e,
          });
        }
        throw e;
      });

      await storeInUser("_id", user._id, infos);
      logger.info(`Refreshed token for ${user.username}`);
      access = infos.accessToken;
    }
    if (access) {
      return spotifyProvider.getHttpClient(access);
    } else {
      throw new SpotifyLoginError("Could not get any access token");
    }
  }

  public async raw(url: string) {
    const client = await this.checkToken();
    return client.get(url);
  }

  public async playTrack(trackUri: string) {
    const client = await this.checkToken();
    return client.put("/me/player/play", { data: { uris: [trackUri] } });
  }

  public async me() {
    const client = await this.checkToken();
    const res = await client.get("/me", { priority: "high" });
    return res.data as SpotifyMe;
  }

  public async playlists() {
    const items: SpotifyPlaylist[] = [];

    let nextUrl = "/me/playlists?limit=50";
    while (nextUrl) {
      const thisUrl = nextUrl;

      const client = await this.checkToken();
      const res = await client.get(thisUrl);
      nextUrl = res.data.next;
      items.push(...res.data.items);
    }
    return items;
  }

  private async handleAddIdsToPlaylist(id: string, ids: string[]) {
    const chunks = chunk(ids, 100);
    for (let i = 0; i < chunks.length; i += 1) {
      const chk = chunks[i]!;

      const client = await this.checkToken();
      await client.post(`/playlists/${id}/items`, {
        data: { uris: chk.map((trackId) => `spotify:track:${trackId}`) },
      });
    }
  }

  public async addToPlaylist(id: string, ids: string[]) {
    await this.checkToken();
    return this.handleAddIdsToPlaylist(id, ids);
  }

  public async createPlaylist(name: string, ids: string[]) {
    const client = await this.checkToken();
    const { data } = await client.post(`/me/playlists`, {
      data: { name, public: true, collaborative: false, description: "" },
    });
    return this.handleAddIdsToPlaylist(data.id, ids);
  }

  async getTrack(id: string) {
    try {
      const client = await this.checkToken();
      const res = await client.get(`/tracks/${id}`);
      return res.data as SpotifyTrack;
    } catch {
      return undefined;
    }
  }

  /**
   * Tunelore: one track for bulk imports, at low priority. Null only when
   * Spotify says the track does not exist (400/404); a 429 or any other error
   * is thrown, so the caller can wait instead of dropping the plays.
   */
  async lookupTrack(id: string): Promise<SpotifyTrack | null> {
    const client = await this.checkToken();
    try {
      const res = await client.get(`/tracks/${id}`, { priority: "low" });
      return res.data as SpotifyTrack;
    } catch (e) {
      if (e instanceof HttpError && (e.status === 400 || e.status === 404)) {
        return null;
      }
      throw e;
    }
  }

  async getTracks(spotifyIds: string[]) {
    const tracks: (SpotifyTrack | undefined)[] = [];
    for (const id of spotifyIds) {
      const track = await this.getTrack(id);
      tracks.push(track);
    }
    return tracks;
  }

  /**
   * Tunelore: under the history import's budget this is bulk work, so it goes
   * out at low priority (a 429 is handed back instead of sleeping the shared
   * queue and blocking the app) and the 429 reaches the caller, which pays for
   * it out of the import budget. Elsewhere it stays as it was: foreground
   * priority, every error swallowed.
   */
  async getAlbum(id: string) {
    const bulk = isBulkImport();
    try {
      const client = await this.checkToken();
      const res = await client.get(
        `/albums/${id}`,
        bulk ? { priority: "low" } : undefined,
      );
      return res.data as SpotifyAlbum;
    } catch (e) {
      if (bulk && e instanceof HttpError && e.status === 429) throw e;
      return undefined;
    }
  }

  async getAlbums(spotifyIds: string[]) {
    const albums: (SpotifyAlbum | undefined)[] = [];
    for (const id of spotifyIds) {
      const album = await this.getAlbum(id);
      albums.push(album);
    }
    return albums;
  }

  /** Tunelore: low priority and a 429 for the caller under the import budget; see `getAlbum`. */
  async getArtist(id: string) {
    const bulk = isBulkImport();
    try {
      const client = await this.checkToken();
      const res = await client.get(
        `/artists/${id}`,
        bulk ? { priority: "low" } : undefined,
      );
      return res.data as SpotifyArtist;
    } catch (e) {
      if (bulk && e instanceof HttpError && e.status === 429) throw e;
      return undefined;
    }
  }

  async getArtists(spotifyIds: string[]) {
    const artists: (SpotifyArtist | undefined)[] = [];
    for (const id of spotifyIds) {
      const artist = await this.getArtist(id);
      artists.push(artist);
    }
    return artists;
  }

  public async search(track: string, artist: string) {
    try {
      const client = await this.checkToken();
      const limitedTrack = track.slice(0, 100);
      const limitedArtist = artist.slice(0, 100);
      const res = await client.get(
        `/search?q=track:${encodeURIComponent(
          limitedTrack,
        )}+artist:${encodeURIComponent(limitedArtist)}&type=track&limit=10`,
      );
      return res.data.tracks.items[0] as SpotifyTrack;
    } catch (e) {
      if (e instanceof HttpError) {
        if (e.status === 404) {
          return undefined;
        }
      }
      throw e;
    }
  }

  /**
   * Tunelore: search for bulk imports, at low priority. Null when nothing
   * matches; a 429 or any other error is thrown.
   */
  async searchTrack(
    track: string,
    artist: string,
  ): Promise<SpotifyTrack | null> {
    const client = await this.checkToken();
    const res = await client.get(
      `/search?q=track:${encodeURIComponent(
        track.slice(0, 100),
      )}+artist:${encodeURIComponent(artist.slice(0, 100))}&type=track&limit=10`,
      { priority: "low" },
    );
    return (res.data.tracks?.items?.[0] as SpotifyTrack | undefined) ?? null;
  }

  // Tunelore
  public async playContext(contextUri: string): Promise<void> {
    const client = await this.checkToken();
    await client.put("/me/player/play", { data: { context_uri: contextUri } });
  }

  public async followedArtists() {
    const items: SpotifyArtist[] = [];

    let nextUrl: string | null = "/me/following?type=artist&limit=50";
    while (nextUrl) {
      const thisUrl: string = nextUrl;

      const client = await this.checkToken();
      const res = await client.get(thisUrl);
      nextUrl = res.data.artists.next;
      items.push(...res.data.artists.items);
    }
    return items;
  }

  /** Albums and singles are fetched apart so prolific artists keep their singles visible. */
  public async artistAlbums(id: string) {
    const items: SpotifyAlbumItem[] = [];
    for (const group of ["album", "single"]) {
      const client = await this.checkToken();
      const res = await client.get(
        `/artists/${id}/albums?include_groups=${group}&limit=20&market=from_token`,
      );
      items.push(...res.data.items);
    }
    return items;
  }

  public async albumTracks(albumId: string): Promise<SpotifyAlbumTrack[]> {
    const client = await this.checkToken();
    const res = await client.get(`/albums/${albumId}/tracks?limit=50`);
    return res.data.items;
  }

  public async createPrivatePlaylist(name: string): Promise<string> {
    const client = await this.checkToken();
    const { data } = await client.post(`/me/playlists`, {
      data: { name, public: false, collaborative: false, description: "" },
    });
    return data.id;
  }

  /** Replaces all items of the playlist; Spotify accepts up to 100 uris. */
  public async replacePlaylist(id: string, uris: string[]): Promise<void> {
    const client = await this.checkToken();
    await client.put(`/playlists/${id}/items`, { data: { uris } });
  }

  public async setPlaylistDescription(
    id: string,
    description: string,
  ): Promise<void> {
    await this.setPlaylistDetails(id, { description });
  }

  /**
   * Renames the playlist, sets its description and/or its visibility.
   * Spotify accepts `collaborative: true` only with `public: false`.
   */
  public async setPlaylistDetails(
    id: string,
    details: {
      name?: string;
      description?: string;
      public?: boolean;
      collaborative?: boolean;
    },
  ): Promise<void> {
    const client = await this.checkToken();
    await client.put(`/playlists/${id}`, { data: details });
  }

  /** Appends uris to the playlist, 100 per request. */
  public async addTracksToPlaylist(id: string, uris: string[]): Promise<void> {
    for (const part of chunk(uris, 100)) {
      const client = await this.checkToken();
      await client.post(`/playlists/${id}/items`, { data: { uris: part } });
    }
  }

  /**
   * Saves items to the user's library, for example a playlist Tunelore
   * created (`spotify:playlist:{id}`). At most 40 uris per request.
   */
  public async saveToLibrary(uris: string[]): Promise<void> {
    const client = await this.checkToken();
    await client.put("/me/library", { params: { uris: uris.join(",") } });
  }

  /** Sets the playlist cover: a base64 JPEG of at most 256 KB. */
  public async setPlaylistCover(id: string, jpegBase64: string): Promise<void> {
    const client = await this.checkToken();
    await client.put(`/playlists/${id}/images`, {
      rawBody: jpegBase64,
      headers: { "Content-Type": "image/jpeg" },
    });
  }

  /** Up to 5 artists matching a free-text query (Tunelore "Ignore artist"). */
  public async searchArtists(query: string): Promise<SpotifyArtistHit[]> {
    const client = await this.checkToken();
    const res = await client.get(
      `/search?q=${encodeURIComponent(query)}&type=artist&limit=5`,
    );
    const items: {
      id: string;
      name: string;
      images?: { url: string; width: number | null }[];
    }[] = res.data.artists?.items ?? [];
    return items.map((a) => {
      const images = [...(a.images ?? [])].sort(
        (x, y) => (x.width ?? 0) - (y.width ?? 0),
      );
      return { id: a.id, name: a.name, image: images[0]?.url ?? null };
    });
  }

  /** Up to 5 tracks for an exact-phrase title and artist search. */
  public async searchTracks(
    title: string,
    artist: string,
  ): Promise<SpotifySearchTrack[]> {
    const q = `track:"${title.slice(0, 100)}" artist:"${artist.slice(0, 100)}"`;
    try {
      const client = await this.checkToken();
      const res = await client.get(
        `/search?q=${encodeURIComponent(q)}&type=track&limit=5`,
      );
      return res.data.tracks.items;
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) {
        return [];
      }
      throw e;
    }
  }
}
