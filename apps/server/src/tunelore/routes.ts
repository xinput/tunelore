import { Router } from "express";
import type { Types } from "mongoose";
import { z } from "zod";

import { UserModel } from "../database/Models";
import { CollaborativeMode } from "../database/queries/collaborative";
import { HttpError } from "../tools/apis/queueHttpClient";
import { SpotifyAPI } from "../tools/apis/spotifyApi";
import { logger } from "../tools/logger";
import {
  admin,
  affinityAllowed,
  logged,
  validate,
  withHttpClient,
} from "../tools/middleware";
import type { LoggedRequest, SpotifyRequest } from "../tools/types";
import {
  rebuildAffinityPlaylist,
  saveAffinityPlaylist,
  BuildRunningError,
  NoTracksError,
  UnknownUsersError,
} from "./affinity/build";
import { AFFINITY_PRESETS } from "./affinity/interval";
import { inviteExpired, parseInviteUrl } from "./affinity/invite";
import {
  deleteAffinityPlaylist,
  findAffinityById,
  findAffinityForMember,
  listAffinityPlaylists,
  setAffinityState,
} from "./affinity/store";
import { router as concertsRouter } from "./concerts/routes";
import { artistRadar, eventFeed, releaseFeed } from "./feeds";
import { healthReport } from "./health";
import { hideEvents, listHiddenEvents, unhideEvents } from "./hidden";
import {
  getGlobal,
  PushPromptModel,
  PushSubscriptionModel,
  WatchlistModel,
  type AffinityPlaylist,
  type TlSettings,
  type WrappedPlaylist,
} from "./models";
import { initVapid, sendTest } from "./notifications";
import { pendingPlayCount } from "./pendingPlays";
import { isPublicUrl, ntfyUrlError } from "./publicUrl";
import {
  isSyncRunning,
  isWeeklyBuildRunning,
  triggerSync,
  triggerWeeklyBuild,
} from "./scheduler";
import {
  getSettings,
  settingsPatchSchema,
  updateSettings,
  weeklyCapsError,
} from "./settings";
import { getSongInfo, getSongLyrics } from "./songInfo";
import {
  listUntrackedArtists,
  retrackArtist,
  untrackArtist,
} from "./untracked";
import { getWrapped } from "./wrapped/cache";
import { userTimezone, yearOf, yearsWithPlays } from "./wrapped/period";
import {
  buildWrappedPlaylist,
  findWrappedPlaylist,
  WrappedBuildRunningError,
} from "./wrapped/playlist";
import { getTimeMachine } from "./wrapped/timeMachine";
import { NoPlaysError } from "./wrapped/types";

export const router = Router();

// Concert tracking: /tunelore/concerts/*
router.use("/concerts", concertsRouter);

const subscribeSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});
const unsubscribeSchema = z.object({ endpoint: z.string() });
const pushPromptQuerySchema = z.object({
  deviceId: z.string().min(1).max(100),
});
// Not `pushPromptSchema`: that name belongs to the Mongoose schema in models.ts.
const pushPromptBodySchema = z.object({
  deviceId: z.string().min(1).max(100),
  decision: z.enum(["enabled", "declined"]),
});
const eventIdsSchema = z.object({
  eventIds: z.array(z.string().min(1).max(200)).min(1).max(100),
});
const artistIdSchema = z.object({ id: z.string().min(1).max(64) });
const untrackSchema = z.object({ name: z.string().min(1).max(500) });
const artistSearchSchema = z.object({ q: z.string().trim().min(1).max(100) });
const affinityIntervalSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("preset"), name: z.enum(AFFINITY_PRESETS) }),
  z
    .object({
      type: z.literal("custom"),
      start: z.coerce.date(),
      end: z.coerce.date(),
    })
    .refine((i) => i.start < i.end, "start must be before end"),
]);
const affinitySaveSchema = z.object({
  userIds: z.array(z.string().min(1).max(64)).min(1).max(20),
  interval: affinityIntervalSchema,
  mode: z.nativeEnum(CollaborativeMode),
  nb: z.number().int().min(10).max(200).default(50),
});
const affinityIdSchema = z.object({ id: z.string().min(1).max(64) });
const affinityInviteSchema = z.object({ url: z.string().max(500).nullable() });
const wrappedYearSchema = z.object({
  year: z.coerce.number().int().min(2000).max(9999),
});
const playSchema = z.object({
  uri: z.string().regex(/^spotify:album:[A-Za-z0-9]{22}$/),
});

async function settingsResponse(
  userId: LoggedRequest["user"]["_id"],
  settings: TlSettings,
) {
  const watchlist = await WatchlistModel.findOne({ userId }).lean();
  const {
    _id,
    __v,
    userId: _userId,
    ...rest
  } = settings as TlSettings & { _id?: unknown; __v?: unknown };
  return {
    settings: rest,
    followScopeMissing: watchlist?.followScopeMissing ?? false,
  };
}

router.get("/releases", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  res.status(200).send(await releaseFeed(user._id));
});

router.get("/events", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  res.status(200).send(await eventFeed(user._id));
});

router.get("/artist/:id/radar", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  res.status(200).send(await artistRadar(user._id, req.params.id));
});

/** Credits and background of a song page; the track is a Spotify id. */
router.get("/track/:id/info", logged, async (req, res) => {
  const info = await getSongInfo(req.params.id);
  if (!info) {
    res.status(404).send({ code: "UNKNOWN_TRACK" });
    return;
  }
  res.status(200).send(info);
});

/** Lyrics of a song page, apart from /info because that one can be slow. */
router.get("/track/:id/lyrics", logged, async (req, res) => {
  const lyrics = await getSongLyrics(req.params.id);
  if (!lyrics) {
    res.status(404).send({ code: "UNKNOWN_TRACK" });
    return;
  }
  res.status(200).send(lyrics);
});

router.get("/import/pending", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  res.status(200).send({ plays: await pendingPlayCount(user._id) });
});

router.get("/admin/health", logged, admin, async (_req, res) => {
  res.status(200).send(await healthReport());
});

router.get("/settings", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  res
    .status(200)
    .send(await settingsResponse(user._id, await getSettings(user._id)));
});

router.put("/settings", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const patch = validate(req.body, settingsPatchSchema);
  if (patch.ntfy?.url) {
    const code = await ntfyUrlError(user._id, patch.ntfy.url);
    if (code) {
      res.status(400).send({ code });
      return;
    }
  }
  if (patch.weekly) {
    const current = await getSettings(user._id);
    const code = weeklyCapsError({ ...current.weekly, ...patch.weekly });
    if (code) {
      res.status(400).send({ code });
      return;
    }
  }
  res
    .status(200)
    .send(
      await settingsResponse(user._id, await updateSettings(user._id, patch)),
    );
});

router.get("/push/key", logged, async (_req, res) => {
  const { vapidPublicKey } = await getGlobal();
  res.status(200).send({ publicKey: vapidPublicKey || (await initVapid()) });
});

router.post("/push/subscribe", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const { endpoint, keys } = validate(req.body, subscribeSchema);
  // The server posts to this address, so it must not be one on the LAN
  if (!(await isPublicUrl(endpoint))) {
    res.status(400).send({ error: "PUSH_ENDPOINT_NOT_PUBLIC" });
    return;
  }
  await PushSubscriptionModel.updateOne(
    { endpoint },
    {
      $set: { userId: user._id, keys },
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true },
  );
  res.status(201).end();
});

router.delete("/push/subscribe", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const { endpoint } = validate(req.body, unsubscribeSchema);
  await PushSubscriptionModel.deleteOne({ endpoint, userId: user._id });
  res.status(204).end();
});

/**
 * This device's recorded intent about push. `null` means it has never
 * answered, so the startup check may ask. Written by the startup banner and
 * by the Radar toggle; a "declined" row stops the silent repair.
 */
router.get("/push/prompt", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const { deviceId } = validate(req.query, pushPromptQuerySchema);
  const prompt = await PushPromptModel.findOne({
    userId: user._id,
    deviceId,
  }).lean();
  res.status(200).send({ decision: prompt?.decision ?? null });
});

router.post("/push/prompt", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const { deviceId, decision } = validate(req.body, pushPromptBodySchema);
  await PushPromptModel.updateOne(
    { userId: user._id, deviceId },
    { $set: { decision, at: new Date() } },
    { upsert: true },
  );
  res.status(204).end();
});

router.post("/notify/test", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  res.status(200).send(await sendTest(user._id));
});

router.post("/play", logged, withHttpClient, async (req, res) => {
  const { client } = req as SpotifyRequest;
  const { uri } = validate(req.body, playSchema);
  try {
    await client.playContext(uri);
  } catch (e) {
    if (e instanceof HttpError) {
      res.status(400).send({ spotifyStatus: e.status });
      return;
    }
    throw e;
  }
  res.status(204).end();
});

router.post("/events/hide", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const { eventIds } = validate(req.body, eventIdsSchema);
  res.status(200).send({ hidden: await hideEvents(user._id, eventIds) });
});

router.post("/events/unhide", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const { eventIds } = validate(req.body, eventIdsSchema);
  res.status(200).send({ restored: await unhideEvents(user._id, eventIds) });
});

router.get("/events/hidden", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  res.status(200).send(await listHiddenEvents(user._id));
});

router.get("/artists/untracked", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  res.status(200).send(await listUntrackedArtists(user._id));
});

router.get("/artists/search", logged, withHttpClient, async (req, res) => {
  const { client } = req as SpotifyRequest;
  const { q } = validate(req.query, artistSearchSchema);
  try {
    res.status(200).send(await client.searchArtists(q));
  } catch (e) {
    if (e instanceof HttpError) {
      res.status(400).send({ spotifyStatus: e.status });
      return;
    }
    throw e;
  }
});

router.post("/artists/:id/untrack", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const { id } = validate(req.params, artistIdSchema);
  const { name } = validate(req.body, untrackSchema);
  await untrackArtist(user._id, id, name);
  res.status(204).end();
});

router.delete("/artists/:id/untrack", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const { id } = validate(req.params, artistIdSchema);
  await retrackArtist(user._id, id);
  res.status(204).end();
});

router.post("/sync", logged, (req, res) => {
  const { user } = req as LoggedRequest;
  if (isSyncRunning(user._id)) {
    res.status(409).send({ reason: "running" });
    return;
  }
  triggerSync(user._id).catch((e) => logger.error("Tunelore: sync failed", e));
  res.status(202).end();
});

router.post("/weekly/build", logged, (req, res) => {
  const { user } = req as LoggedRequest;
  if (isWeeklyBuildRunning()) {
    res.status(409).send({ reason: "running" });
    return;
  }
  triggerWeeklyBuild(user._id).catch((e) =>
    logger.error("Tunelore: weekly build failed", e),
  );
  res.status(202).end();
});

async function affinityDtos(
  viewerId: Types.ObjectId,
  docs: AffinityPlaylist[],
) {
  const users = await UserModel.find(
    { _id: { $in: docs.flatMap((d) => d.userIds) } },
    { username: 1 },
  ).lean();
  const names = new Map(users.map((u) => [u._id.toString(), u.username]));
  return docs.map((d) => ({
    id: d._id.toString(),
    playlistId: d.playlistId,
    name: d.name,
    owner: {
      id: d.ownerId.toString(),
      username: names.get(d.ownerId.toString()) ?? "",
    },
    /** The viewer created it: only the creator may forget it. */
    mine: d.ownerId.equals(viewerId),
    users: d.userIds.map((id) => ({
      id: id.toString(),
      username: names.get(id.toString()) ?? "",
    })),
    interval: d.interval,
    mode: d.mode,
    nb: d.nb,
    lastBuiltAt: d.lastBuiltAt,
    lastTrackCount: d.lastTrackCount,
    invite: d.inviteUrl
      ? {
          url: d.inviteUrl,
          setAt: d.inviteSetAt,
          expired: inviteExpired(d.inviteSetAt),
        }
      : null,
  }));
}

/** Shared playlists are written with the creator's token, not the caller's. */
const spotifyFor = (user: { _id: Types.ObjectId }) =>
  new SpotifyAPI(user._id.toString());

/** Builds the playlist and answers with it, or maps the known failures. */
async function sendAffinityBuild(
  req: LoggedRequest,
  res: Parameters<Parameters<typeof router.post>[1]>[1],
  build: () => Promise<AffinityPlaylist>,
) {
  try {
    const doc = await build();
    const [dto] = await affinityDtos(req.user._id, [doc]);
    res.status(200).send(dto);
  } catch (e) {
    if (e instanceof UnknownUsersError) {
      res.status(400).send({ reason: "unknown_users" });
    } else if (e instanceof NoTracksError) {
      res.status(422).send({ reason: "no_tracks" });
    } else if (e instanceof BuildRunningError) {
      res.status(409).send({ reason: "running" });
    } else if (e instanceof HttpError) {
      res.status(400).send({ spotifyStatus: e.status });
    } else {
      throw e;
    }
  }
}

router.get("/affinity/playlists", logged, affinityAllowed, async (req, res) => {
  const { user } = req as LoggedRequest;
  res
    .status(200)
    .send(await affinityDtos(user._id, await listAffinityPlaylists(user._id)));
});

router.post(
  "/affinity/playlists",
  logged,
  affinityAllowed,
  async (req, res) => {
    const loggedReq = req as LoggedRequest;
    const input = validate(req.body, affinitySaveSchema);
    await sendAffinityBuild(loggedReq, res, () =>
      saveAffinityPlaylist(loggedReq.user, input, spotifyFor),
    );
  },
);

router.post(
  "/affinity/playlists/:id/build",
  logged,
  affinityAllowed,
  async (req, res) => {
    const loggedReq = req as LoggedRequest;
    const { id } = validate(req.params, affinityIdSchema);
    const doc = await findAffinityForMember(loggedReq.user._id, id);
    if (!doc) {
      res.status(404).end();
      return;
    }
    await sendAffinityBuild(loggedReq, res, () =>
      rebuildAffinityPlaylist(doc, spotifyFor),
    );
  },
);

/** The creator pastes (or clears) the Spotify invite link for members. */
router.put(
  "/affinity/playlists/:id/invite",
  logged,
  affinityAllowed,
  async (req, res) => {
    const { user } = req as LoggedRequest;
    const { id } = validate(req.params, affinityIdSchema);
    const { url } = validate(req.body, affinityInviteSchema);
    const doc = await findAffinityById(user._id, id);
    if (!doc) {
      res.status(404).end();
      return;
    }
    const inviteUrl = url === null ? null : parseInviteUrl(url, doc.playlistId);
    if (url !== null && inviteUrl === null) {
      res.status(400).send({ reason: "invalid_invite" });
      return;
    }
    await setAffinityState(doc._id, {
      inviteUrl,
      inviteSetAt: inviteUrl ? new Date() : null,
    });
    const [dto] = await affinityDtos(user._id, [
      (await findAffinityById(user._id, id))!,
    ]);
    res.status(200).send(dto);
  },
);

router.delete(
  "/affinity/playlists/:id",
  logged,
  affinityAllowed,
  async (req, res) => {
    const { user } = req as LoggedRequest;
    const { id } = validate(req.params, affinityIdSchema);
    res.status((await deleteAffinityPlaylist(user._id, id)) ? 204 : 404).end();
  },
);

function wrappedPlaylistDto(doc: WrappedPlaylist | null) {
  return (
    doc && {
      year: doc.year,
      playlistId: doc.playlistId,
      lastBuiltAt: doc.lastBuiltAt,
      lastTrackCount: doc.lastTrackCount,
    }
  );
}

router.get("/wrapped/years", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const now = new Date();
  const tz = userTimezone(user);
  res
    .status(200)
    .send({ years: await yearsWithPlays(user, now), current: yearOf(now, tz) });
});

router.get("/wrapped/:year", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const { year } = validate(req.params, wrappedYearSchema);
  try {
    res.status(200).send(await getWrapped(user, year));
  } catch (e) {
    if (e instanceof NoPlaysError) {
      res.status(422).send({ reason: "no_plays" });
      return;
    }
    throw e;
  }
});

router.get("/wrapped/:year/time-machine", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const { year } = validate(req.params, wrappedYearSchema);
  res.status(200).send({ years: await getTimeMachine(user, year) });
});

router.get("/wrapped/:year/playlist", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const { year } = validate(req.params, wrappedYearSchema);
  res
    .status(200)
    .json(wrappedPlaylistDto(await findWrappedPlaylist(user._id, year)));
});

router.post(
  "/wrapped/:year/playlist",
  logged,
  withHttpClient,
  async (req, res) => {
    const { user, client } = req as LoggedRequest & SpotifyRequest;
    const { year } = validate(req.params, wrappedYearSchema);
    try {
      const doc = await buildWrappedPlaylist(user, year, client);
      res.status(200).send(wrappedPlaylistDto(doc));
    } catch (e) {
      if (e instanceof NoPlaysError) {
        res.status(422).send({ reason: "no_plays" });
      } else if (e instanceof WrappedBuildRunningError) {
        res.status(409).send({ reason: "running" });
      } else if (e instanceof HttpError) {
        res.status(400).send({ spotifyStatus: e.status });
      } else {
        throw e;
      }
    }
  },
);
