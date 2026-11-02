import { Types } from "mongoose";
import { expect, it, vi } from "vitest";

import { ArtistModel, InfosModel, TrackModel } from "../../src/database/Models";
import { PrivacyImporter } from "../../src/tools/importers/privacy";
import { PendingPlayModel } from "../../src/tunelore/models";
import { searchKey } from "../../src/tunelore/nameMatch";
import { makeUser, useMemoryMongo } from "./helpers";

vi.mock("../../src/tunelore/scheduler", () => ({
  triggerPendingPlays: vi.fn(async () => {}),
}));

useMemoryMongo();

it("stores known tracks by name and parks the rest for a search", async () => {
  const user = await makeUser();
  await ArtistModel.create({ id: "ar1", name: "Band" });
  await TrackModel.create({
    id: "t1",
    name: "Song",
    artists: ["ar1"],
    album: "al1",
    duration_ms: 200_000,
  });
  const importer = new PrivacyImporter(user);
  await importer.initWithJSONContent([
    {
      endTime: "2026-11-02 10:00",
      artistName: "Band",
      trackName: "Song",
      msPlayed: 200_000,
    },
    {
      endTime: "2026-11-02 10:05",
      artistName: "Band",
      trackName: "New",
      msPlayed: 200_000,
    },
    {
      endTime: "2026-11-02 10:06",
      artistName: "Band",
      trackName: "Song",
      msPlayed: 5_000,
    },
  ]);
  expect(await importer.run(new Types.ObjectId().toString())).toBe(true);

  const infos = await InfosModel.find({ owner: user._id }).lean();
  expect(infos.map((i) => [i.id, i.played_at.toISOString()])).toEqual([
    ["t1", "2026-11-02T10:00:00.000Z"],
  ]);
  const pending = await PendingPlayModel.find().lean();
  expect(pending.map((p) => p.trackId)).toEqual([searchKey("New", "Band")]);
});
