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
}
