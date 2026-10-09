import { Types } from "mongoose";

import { UserModel } from "../../database/Models";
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
import {
  findAffinityById,
  setAffinityState,
  upsertAffinitySettings,
} from "./store";

/** Extra rows fetched so ignored artists can be dropped and nb still met. */
const IGNORED_HEADROOM = 50;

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

/** Owner + key pairs being built; one server process, so memory is enough. */
const running = new Set<string>();

/**
 * Builds the playlist of `owner` for the selected users: ranks shared songs,
 * drops the owner's ignored artists, writes the playlist and stores the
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
  const lock = `${owner._id.toString()}:${key}`;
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
    const ignored = await ignoredArtists(owner._id);
    const rows = await getCollaborativeBestSongs(
      userIds,
      start,
      end,
      input.mode,
      input.nb + IGNORED_HEADROOM,
    );
    const uris = rows
      .filter((row) => !ignored.ids.has(row.artist.id))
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
      interval: input.interval,
      mode: input.mode,
      nb: input.nb,
    });
    const description = affinityDescription(input.mode, input.interval, now);
    await writeAffinityPlaylist(doc, spotify, uris, name, description);
    await setAffinityState(doc._id, {
      name,
      lastBuiltAt: now,
      lastTrackCount: uris.length,
    });
    return (await findAffinityById(owner._id, doc._id.toString()))!;
  } finally {
    running.delete(lock);
  }
}
