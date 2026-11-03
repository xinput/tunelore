import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { app } from "../../src/app";
import { AlbumModel, ArtistModel, TrackModel } from "../../src/database/Models";
import { authCookie, makeUser, playTrack, useMemoryMongo } from "./helpers";

vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));

useMemoryMongo();

async function album() {
  await ArtistModel.create({ id: "ar1", name: "Glass Harbor" });
  await AlbumModel.create({ id: "al1", name: "Tides", artists: ["ar1"] });
  for (const id of ["t1", "t2"]) {
    await TrackModel.create({
      id,
      name: id,
      album: "al1",
      artists: ["ar1"],
      duration_ms: 200_000,
    });
  }
}

describe("GET /album/:id/stats", () => {
  // The album page reads total and bestPeriod; without them it rendered blank.
  it("sends the total and the best months", async () => {
    const user = await makeUser();
    await album();
    const extra = { albumId: "al1" };
    await playTrack(
      user._id,
      "t1",
      "ar1",
      [new Date("2026-03-01"), new Date("2026-03-02"), new Date("2026-05-01")],
      extra,
    );
    await playTrack(user._id, "t2", "ar1", [new Date("2026-03-03")], extra);

    const res = await request(app)
      .get("/album/al1/stats")
      .set("Cookie", await authCookie(user._id.toString()));

    expect(res.status).toBe(200);
    expect(res.body.total).toEqual({ count: 4 });
    expect(res.body.tracks).toHaveLength(2);
    expect(res.body.bestPeriod[0]).toMatchObject({
      _id: { year: 2026, month: 3 },
      count: 3,
      total: 4,
    });
  });

  it("says never listened instead of sending an empty album", async () => {
    const user = await makeUser();
    await album();
    const res = await request(app)
      .get("/album/al1/stats")
      .set("Cookie", await authCookie(user._id.toString()));
    expect(res.body).toEqual({ code: "NEVER_LISTENED" });
  });
});
