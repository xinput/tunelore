import { Types } from "mongoose";
import { expect, it, vi } from "vitest";

import { ImporterStateModel, UserModel } from "../../src/database/Models";
import { deleteUser } from "../../src/tools/user";
import {
  AffinityPlaylistModel,
  AlertModel,
  PendingPlayModel,
  PushSubscriptionModel,
  SettingsModel,
} from "../../src/tunelore/models";
import { storePlays } from "../../src/tunelore/pendingPlays";
import { getSettings } from "../../src/tunelore/settings";
import { makeUser, useMemoryMongo } from "./helpers";

vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));

useMemoryMongo();

async function fill(userId: Types.ObjectId) {
  await getSettings(userId);
  await storePlays(userId.toString(), [
    {
      trackId: "t",
      playedAt: new Date("2020-01-01"),
      trackName: "T",
      artistName: "A",
    },
  ]);
  await PushSubscriptionModel.create({
    userId,
    endpoint: `https://push/${userId.toString()}`,
    keys: { p256dh: "k", auth: "a" },
  });
  await AlertModel.create({
    userId,
    kind: "release",
    itemId: "r",
    status: "notified",
    at: new Date(),
  });
  await ImporterStateModel.collection.insertOne({ user: userId });
}

it("deletes everything stored for the user and nothing of others", async () => {
  const [gone, stays] = [await makeUser(), await makeUser()];
  await fill(gone._id);
  await fill(stays._id);
  // Created by the one who stays; it could never be built again
  await AffinityPlaylistModel.collection.insertOne({
    ownerId: stays._id,
    userIds: [gone._id, stays._id],
    key: "k",
  });
  await deleteUser(gone._id.toString());
  expect(await UserModel.countDocuments()).toBe(1);
  expect(await PendingPlayModel.distinct("owner")).toEqual([stays._id]);
  expect(await SettingsModel.distinct("userId")).toEqual([stays._id]);
  expect(await PushSubscriptionModel.distinct("userId")).toEqual([stays._id]);
  expect(await AlertModel.distinct("userId")).toEqual([stays._id]);
  expect(await ImporterStateModel.countDocuments()).toBe(1);
  expect(await AffinityPlaylistModel.countDocuments()).toBe(0);
});
