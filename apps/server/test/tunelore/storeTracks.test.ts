import { expect, it, vi } from "vitest";

import { ArtistModel } from "../../src/database/Models";
import type { Artist } from "../../src/database/schemas/artist";
import { storeTrackAlbumArtist } from "../../src/spotify/dbTools";
import { useMemoryMongo } from "./helpers";

vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

useMemoryMongo();

it("stores the rest when the import stored one of the artists meanwhile", async () => {
  await ArtistModel.syncIndexes();
  await ArtistModel.create({ id: "a", name: "First" });
  await storeTrackAlbumArtist({
    artists: [
      { id: "a", name: "Second" },
      { id: "b", name: "New" },
    ] as Artist[],
  });
  const names = (await ArtistModel.find().sort({ id: 1 }).lean()).map(
    (a) => a.name,
  );
  expect(names).toEqual(["First", "New"]);
});
