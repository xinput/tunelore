import { Types } from "mongoose";
import { it, expect } from "vitest";

import {
  AlertModel,
  GlobalModel,
  ReleaseModel,
  getGlobal,
} from "../../src/tunelore/models";
import { useMemoryMongo } from "./helpers";

useMemoryMongo();

it("rejects a second alert for the same user, kind and item", async () => {
  const userId = new Types.ObjectId();
  await AlertModel.create({
    userId,
    kind: "release",
    itemId: "a1",
    status: "notified",
    at: new Date(),
  });
  await expect(
    AlertModel.create({
      userId,
      kind: "release",
      itemId: "a1",
      status: "baseline",
      at: new Date(),
    }),
  ).rejects.toThrow(/E11000/);
});

it("allows the same alert for two users", async () => {
  for (const userId of [new Types.ObjectId(), new Types.ObjectId()]) {
    await AlertModel.create({
      userId,
      kind: "release",
      itemId: "a1",
      status: "notified",
      at: new Date(),
    });
  }
  expect(await AlertModel.countDocuments()).toBe(2);
});

it("getGlobal creates one document and returns it on later calls", async () => {
  const a = await getGlobal();
  const b = await getGlobal();
  expect(a._id.toString()).toBe(b._id.toString());
  expect(a.jambaseCount).toBe(0);
  expect(await GlobalModel.countDocuments()).toBe(1);
});

it("uses tl_ collection names", () => {
  expect(ReleaseModel.collection.name).toBe("tl_releases");
  expect(AlertModel.collection.name).toBe("tl_alerts");
});

it("getGlobal creates a single document under concurrent first calls", async () => {
  await Promise.all([getGlobal(), getGlobal(), getGlobal(), getGlobal()]);
  expect(await GlobalModel.countDocuments()).toBe(1);
});
