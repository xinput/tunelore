import { describe, expect, it } from "vitest";

import { ArtistModel, TrackModel } from "../../src/database/Models";
import {
  findMatch,
  isSearchKey,
  matchByName,
  searchKey,
} from "../../src/tunelore/nameMatch";
import { makeUser, playTrack, useMemoryMongo } from "./helpers";

useMemoryMongo();

async function track(id: string, name: string, artistIds: string[]) {
  await TrackModel.create({ id, name, artists: artistIds, album: `al-${id}` });
}

describe("matchByName", () => {
  it("finds a stored track by exact track and artist name", async () => {
    const user = await makeUser();
    await ArtistModel.create({ id: "ar1", name: "Band" });
    await track("t1", "Song", ["ar1"]);
    await track("t2", "Song", ["ar-other"]);
    const m = await matchByName(user._id.toString(), [
      { trackName: "Song", artistName: "Band" },
      { trackName: "Unknown", artistName: "Band" },
    ]);
    expect(findMatch(m, "Song", "Band")).toEqual({
      trackId: "t1",
      sameAs: ["t1"],
    });
    expect(findMatch(m, "Unknown", "Band")).toBeUndefined();
  });

  it("prefers the version the user played most", async () => {
    const user = await makeUser();
    await ArtistModel.create({ id: "ar1", name: "Band" });
    await track("album", "Song", ["ar1"]);
    await track("single", "Song", ["ar1"]);
    await playTrack(user._id, "single", "ar1", [
      new Date("2020-01-01T10:00:00Z"),
    ]);
    const m = await matchByName(user._id.toString(), [
      { trackName: "Song", artistName: "Band" },
    ]);
    expect(findMatch(m, "Song", "Band")?.trackId).toBe("single");
    expect(findMatch(m, "Song", "Band")?.sameAs.sort()).toEqual([
      "album",
      "single",
    ]);
  });
});

describe("searchKey", () => {
  it("is told apart from a Spotify id", () => {
    expect(isSearchKey(searchKey("Song", "Band"))).toBe(true);
    expect(isSearchKey("4uLU6hMCjMI75M1A2tKUQC")).toBe(false);
  });
});
