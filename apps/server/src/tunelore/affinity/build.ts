import { Types } from "mongoose";

import { InfosModel, UserModel } from "../../database/Models";
import {
  CollaborativeMode,
  getCollaborativeBestSongs,
} from "../../database/queries/collaborative";
import type { User } from "../../database/schemas/user";
import type { AffinityPlaylist } from "../models";
import { ignoredArtists } from "../untracked";
import { type AffinityInterval, resolveInterval } from "./interval";
import {
  affinityDescription,
  affinityKey,
  affinityPlaylistName,
} from "./naming";
import { type AffinityPlaylistApi, writeAffinityPlaylist } from "./playlist";
import { isSpokenWord, SPOKEN_WORD_HEADROOM } from "./spokenWord";
import {
  findAffinityById,
  findSharedAffinityByKey,
  setAffinityState,
  upsertAffinitySettings,
} from "./store";

export class NoTracksError extends Error {
  constructor() {
    super("Tunelore affinity: no shared tracks");
  }
}

export class BuildRunningError extends Error {
  constructor() {
    super("Tunelore affinity: playlist is already updating");
  }
}

export class UnknownUsersError extends Error {
  constructor() {
    super("Tunelore affinity: unknown user ids");
  }
}

export interface AffinityBuildInput {
  userIds: string[];
  interval: AffinityInterval;
  mode: CollaborativeMode;
  nb: number;
}

/**
 * Keys (user sets) being built; one server process, so memory is enough.
 * Keyed by user set, not owner, because every member can rebuild a playlist.
 */
const running = new Set<string>();

/**
 * Builds the playlist of `owner` for the selected users: ranks shared songs,
 * drops the owner's ignored artists and spoken word (audiobooks, audio dramas,
 * podcasts released as music; see spokenWord.ts), writes the playlist and stores the
 * settings. A second build of the same playlist while one runs throws
 * BuildRunningError; an empty result throws NoTracksError before Spotify is
 * touched.
 */
export async function buildAffinityPlaylist(
  owner: User,
  input: AffinityBuildInput,
  spotify: AffinityPlaylistApi,
  now = new Date(),
): Promise<AffinityPlaylist> {
  if (!input.userIds.every((id) => Types.ObjectId.isValid(id))) {
    throw new UnknownUsersError();
  }
  const { userIds, key } = affinityKey(owner._id.toString(), input.userIds);
  const lock = key;
  if (running.has(lock)) {
    throw new BuildRunningError();
  }
  running.add(lock);
  try {
    const users = await UserModel.find(
      { _id: { $in: userIds } },
      { username: 1, firstListenedAt: 1 },
    ).lean();
    if (users.length !== userIds.length) {
      throw new UnknownUsersError();
    }
    const { start, end } = resolveInterval(
      input.interval,
      users.flatMap((u) => (u.firstListenedAt ? [u.firstListenedAt] : [])),
      now,
    );
    // The ranking divides by each user's play count; a user without plays
    // in the period shares nothing anyway.
    // Same filter as basicMatchUsers in the ranking query.
    const played = await Promise.all(
      userIds.map((id) =>
        InfosModel.exists({
          owner: new Types.ObjectId(id),
          blacklistedBy: { $exists: false },
          played_at: { $gt: start, $lt: end },
        }),
      ),
    );
    if (played.some((p) => !p)) {
      throw new NoTracksError();
    }
    const ignored = await ignoredArtists(owner._id);
    const rows = await getCollaborativeBestSongs(
      userIds,
      start,
      end,
      input.mode,
      input.nb + SPOKEN_WORD_HEADROOM,
    );
    const uris = rows
      // Minima ranks by the user who played a song least; minima 0 means
      // somebody never played it, so the order of those rows is arbitrary.
      // Average keeps them, like the Affinity page.
      .filter(
        (row) =>
          (input.mode !== CollaborativeMode.MINIMA || row.minima > 0) &&
          !ignored.ids.has(row.artist.id) &&
          !isSpokenWord(row),
      )
      .slice(0, input.nb)
      .map((row) => `spotify:track:${row.track.id}`);
    if (uris.length === 0) {
      throw new NoTracksError();
    }

    const ownerId = owner._id.toString();
    const name = affinityPlaylistName(
      owner.username,
      users.filter((u) => u._id.toString() !== ownerId).map((u) => u.username),
    );
    const doc = await upsertAffinitySettings(owner._id, {
      userIds: userIds.map((id) => new Types.ObjectId(id)),
      key,
      name,
      interval: input.interval,
      mode: input.mode,
      nb: input.nb,
    });
    const description = affinityDescription(input.mode, input.interval, now);
    await writeAffinityPlaylist(doc, spotify, uris, name, description);
    await setAffinityState(doc._id, {
      lastBuiltAt: now,
      lastTrackCount: uris.length,
    });
    return (await findAffinityById(owner._id, doc._id.toString()))!;
  } finally {
    running.delete(lock);
  }
}

/** Spotify client of a user; tests pass a fake. */
export type SpotifyFor = (user: User) => AffinityPlaylistApi;

/**
 * Rebuilds a stored playlist as its creator: the creator's Spotify account,
 * settings and ignored artists, whichever member asked.
 */
export async function rebuildAffinityPlaylist(
  doc: AffinityPlaylist,
  spotifyFor: SpotifyFor,
  now = new Date(),
): Promise<AffinityPlaylist> {
  const owner = await UserModel.findById(doc.ownerId).lean();
  if (!owner) {
    throw new UnknownUsersError();
  }
  return buildAffinityPlaylist(
    owner,
    {
      userIds: doc.userIds.map(String),
      interval: doc.interval,
      mode: doc.mode,
      nb: doc.nb,
    },
    spotifyFor(owner),
    now,
  );
}

/**
 * Saves the playlist `requester` asked for. When another member already
 * created one for the same users, that playlist is rebuilt with its stored
 * settings instead: one shared playlist per set of users, and only its
 * creator changes the settings.
 */
export async function saveAffinityPlaylist(
  requester: User,
  input: AffinityBuildInput,
  spotifyFor: SpotifyFor,
  now = new Date(),
): Promise<AffinityPlaylist> {
  if (!input.userIds.every((id) => Types.ObjectId.isValid(id))) {
    throw new UnknownUsersError();
  }
  const { key } = affinityKey(requester._id.toString(), input.userIds);
  const existing = await findSharedAffinityByKey(requester._id, key);
  if (existing && !existing.ownerId.equals(requester._id)) {
    return rebuildAffinityPlaylist(existing, spotifyFor, now);
  }
  return buildAffinityPlaylist(requester, input, spotifyFor(requester), now);
}
