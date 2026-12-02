import { describe, expect, it } from "vitest";

import { InfosModel } from "../../../src/database/Models";
import { ensureWrappedIndexes } from "../../../src/tunelore/wrapped/indexes";
import { useMemoryMongo } from "../helpers";

useMemoryMongo();

describe("ensureWrappedIndexes", () => {
  it("adds an owner-first index on infos for the per-user Wrapped queries", async () => {
    await ensureWrappedIndexes();
    const keys = (await InfosModel.collection.indexes()).map((i) => i.key);
    expect(keys).toContainEqual({ owner: 1, primaryArtistId: 1, played_at: 1 });
    expect(keys).toContainEqual({ owner: 1, artistIds: 1, played_at: 1 });
  });
});
