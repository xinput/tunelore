import { InfosModel } from "../../database/Models";

/**
 * Upstream indexes plays by single fields only. Wrapped's per-user queries
 * (discovery's first plays, the play count) need an owner-first index, or
 * they read every user's plays.
 */
export async function ensureWrappedIndexes(): Promise<void> {
  await InfosModel.collection.createIndex(
    { owner: 1, primaryArtistId: 1, played_at: 1 },
    { name: "tl_wrapped_owner_artist_played" },
  );
  // Credited artists (featured ones too): Wrapped and the artist pages.
  await InfosModel.collection.createIndex(
    { owner: 1, artistIds: 1, played_at: 1 },
    { name: "tl_owner_artists_played" },
  );
  // Import dedupe: a stored play of the same track around the same time.
  await InfosModel.collection.createIndex(
    { owner: 1, id: 1, played_at: 1 },
    { name: "tl_owner_track_played" },
  );
}
