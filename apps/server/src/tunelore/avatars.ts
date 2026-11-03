import { UserModel } from "../database/Models";
import { SpotifyAPI, type SpotifyMe } from "../tools/apis/spotifyApi";
import { logger } from "../tools/logger";

/** Avatars show at up to 44 px; twice that keeps them sharp on retina. */
const MIN_AVATAR_PX = 88;

/**
 * The Spotify profile picture for an avatar: the smallest image that is still
 * sharp, else the largest one. Null when the profile has no picture.
 */
export function avatarUrlOf(me: Pick<SpotifyMe, "images">): string | null {
  const images = [...(me.images ?? [])].sort(
    (a, b) => (a.width ?? 0) - (b.width ?? 0),
  );
  const sharp = images.find((i) => (i.width ?? 0) >= MIN_AVATAR_PX);
  return (sharp ?? images.at(-1))?.url ?? null;
}

/**
 * Fetches the profile picture of users who logged in before Tunelore stored
 * it: one Spotify request per user, once. Later logins keep it current.
 */
export async function backfillAvatars(
  fetchMe: (userId: string) => Promise<SpotifyMe> = (id) =>
    new SpotifyAPI(id).me(),
): Promise<void> {
  const users = await UserModel.find(
    { avatarUrl: { $exists: false } },
    { _id: 1 },
  ).lean();
  for (const { _id } of users) {
    try {
      const avatarUrl = avatarUrlOf(await fetchMe(_id.toString()));
      await UserModel.updateOne({ _id }, { $set: { avatarUrl } });
    } catch (e) {
      logger.warn(`[tunelore] avatar for user ${_id} failed, next start`, e);
    }
  }
}
