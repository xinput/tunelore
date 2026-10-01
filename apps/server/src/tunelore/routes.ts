import { Router } from "express";
import { z } from "zod";

import { HttpError } from "../tools/apis/queueHttpClient";
import { logger } from "../tools/logger";
import { logged, validate, withHttpClient } from "../tools/middleware";
import type { LoggedRequest, SpotifyRequest } from "../tools/types";
import { artistRadar, eventFeed, releaseFeed } from "./feeds";
import {
  getGlobal,
  PushSubscriptionModel,
  WatchlistModel,
  type TlSettings,
} from "./models";
import { initVapid, sendTest } from "./notifications";
import { triggerSync } from "./scheduler";
import { getSettings, settingsPatchSchema, updateSettings } from "./settings";

export const router = Router();

const subscribeSchema = z.object({
  endpoint: z.url(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});
const unsubscribeSchema = z.object({ endpoint: z.string() });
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

router.get("/settings", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  res
    .status(200)
    .send(await settingsResponse(user._id, await getSettings(user._id)));
});

router.put("/settings", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const patch = validate(req.body, settingsPatchSchema);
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

router.post("/sync", logged, (_req, res) => {
  triggerSync().catch((e) => logger.error("Tunelore: sync failed", e));
  res.status(202).end();
});
