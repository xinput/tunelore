import request from "supertest";
import { expect, it, vi } from "vitest";

import { app } from "../../src/app";
import { ArtistModel, GlobalPreferencesModel } from "../../src/database/Models";
import { searchArtist } from "../../src/database/queries/artist";
import { retryPromise } from "../../src/tools/misc";
import { useMemoryMongo } from "./helpers";

vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));

useMemoryMongo();

it("searches for special characters as text", async () => {
  await ArtistModel.create({ id: "p", name: "P!nk (live" });
  await ArtistModel.create({ id: "q", name: "Queen" });
  expect((await searchArtist("(")).map((a) => a.id)).toEqual(["p"]);
  expect(await searchArtist(".")).toEqual([]);
});

it("returns to the app when the user cancels the Spotify login", async () => {
  await GlobalPreferencesModel.create({});
  const res = await request(app).get(
    "/oauth/spotify/callback?error=access_denied&state=s",
  );
  expect(res.status).toBe(302);
});

it("does not retry what another try cannot fix", async () => {
  const fn = vi.fn(async () => {
    throw new Error("login");
  });
  await expect(retryPromise(fn, 5, 30, () => false)).rejects.toThrow("login");
  expect(fn).toHaveBeenCalledTimes(1);
});
