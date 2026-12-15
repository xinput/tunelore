import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import { deliverNew } from "../../src/tunelore/alerts";
import {
  AlertModel,
  type Release,
  type TlEvent,
} from "../../src/tunelore/models";
import { getSettings, updateSettings } from "../../src/tunelore/settings";
import { useMemoryMongo } from "./helpers";

vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

useMemoryMongo();

const rel = (id: string) =>
  ({
    id,
    artistId: "a",
    artistName: "A",
    title: id,
    type: "single",
    releaseDate: "2026-09-30",
  }) as Release;

describe("deliverNew", () => {
  it("first run writes baseline entries and sends nothing", async () => {
    const u = new Types.ObjectId();
    const notifier = vi.fn();
    const r = await deliverNew(u, "release", [rel("r1"), rel("r2")], notifier);
    expect(r).toEqual({ baseline: true, sent: 0 });
    expect(notifier).not.toHaveBeenCalled();
    expect(
      await AlertModel.countDocuments({ userId: u, status: "baseline" }),
    ).toBe(2);
    expect((await getSettings(u)).baselineAt.releases).toBeInstanceOf(Date);
  });

  it("second run notifies only new items", async () => {
    const u = new Types.ObjectId();
    const notifier = vi.fn();
    await deliverNew(u, "release", [rel("r1")], notifier);
    const r = await deliverNew(u, "release", [rel("r1"), rel("r2")], notifier);
    expect(r).toEqual({ baseline: false, sent: 1 });
    expect(notifier).toHaveBeenCalledWith(u, "release", [
      expect.objectContaining({ id: "r2" }),
    ]);
  });

  it("two users are independent", async () => {
    const [a, b] = [new Types.ObjectId(), new Types.ObjectId()];
    const notifier = vi.fn();
    await deliverNew(a, "release", [rel("r1")], notifier);
    await deliverNew(a, "release", [rel("r2")], notifier);
    const r = await deliverNew(b, "release", [rel("r1"), rel("r2")], notifier);
    expect(r.baseline).toBe(true);
  });

  it("records as notified without sending when the switch is off", async () => {
    const u = new Types.ObjectId();
    const notifier = vi.fn();
    await deliverNew(u, "event", [], notifier);
    await updateSettings(u, { notify: { events: false } });
    const r = await deliverNew(
      u,
      "event",
      [rel("e1") as unknown as TlEvent],
      notifier,
    );
    expect(r).toEqual({ baseline: false, sent: 0 });
    expect(notifier).not.toHaveBeenCalled();
    expect(
      await AlertModel.countDocuments({
        userId: u,
        itemId: "e1",
        status: "notified",
      }),
    ).toBe(1);
  });

  it("does not record items when the notifier throws, so the next run resends them", async () => {
    const u = new Types.ObjectId();
    await deliverNew(u, "release", [], vi.fn());
    await expect(
      deliverNew(
        u,
        "release",
        [rel("r1")],
        vi.fn().mockRejectedValue(new Error("down")),
      ),
    ).resolves.toEqual({ baseline: false, sent: 0 });
    expect(await AlertModel.countDocuments({ userId: u, itemId: "r1" })).toBe(
      0,
    );
    const notifier = vi.fn();
    await expect(
      deliverNew(u, "release", [rel("r1")], notifier),
    ).resolves.toEqual({ baseline: false, sent: 1 });
    expect(notifier).toHaveBeenCalledWith(u, "release", [rel("r1")]);
    expect(await AlertModel.countDocuments({ userId: u, itemId: "r1" })).toBe(
      1,
    );
  });

  it("ignores duplicate-key errors from entries written concurrently", async () => {
    const u = new Types.ObjectId();
    await deliverNew(u, "release", [], vi.fn());
    const notifier = vi.fn(async () => {
      await AlertModel.create({
        userId: u,
        kind: "release",
        itemId: "r1",
        status: "notified",
        at: new Date(),
      });
    });
    await expect(
      deliverNew(u, "release", [rel("r1"), rel("r2")], notifier),
    ).resolves.toEqual({ baseline: false, sent: 2 });
    expect(await AlertModel.countDocuments({ userId: u })).toBe(2);
  });
});
