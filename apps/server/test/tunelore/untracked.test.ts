import { describe, expect, it } from "vitest";

import {
  ignoredArtists,
  listUntrackedArtists,
  untrackArtist,
} from "../../src/tunelore/untracked";
import { artistKey } from "../../src/tunelore/weekly/normalize";
import { knownTrack, makeUser, useMemoryMongo } from "./helpers";

useMemoryMongo();

describe("ignoredArtists", () => {
  it("returns Spotify ids and artist keys of ignored artists", async () => {
    const user = await makeUser();
    await untrackArtist(user._id, "sp1", "Of Mice & Men");
    const ignored = await ignoredArtists(user._id);
    expect([...ignored.ids]).toEqual(["sp1"]);
    expect(ignored.names.has(artistKey("of mice and men"))).toBe(true);
  });

  it("is empty for a user who ignored nobody", async () => {
    const user = await makeUser();
    const ignored = await ignoredArtists(user._id);
    expect(ignored.ids.size).toBe(0);
    expect(ignored.names.size).toBe(0);
  });
});

describe("untrackArtist", () => {
  it("works for an artist that was never watched or played", async () => {
    const user = await makeUser();
    await untrackArtist(user._id, "stranger", "Stranger");
    expect(
      (await listUntrackedArtists(user._id)).map((a) => a.artistId),
    ).toEqual(["stranger"]);
  });
});

describe("listUntrackedArtists", () => {
  it("says whether Tunelore knows the artist, so the client can link it", async () => {
    const user = await makeUser();
    await knownTrack("t1", "Song", "known", "Known");
    await untrackArtist(user._id, "known", "Known");
    await untrackArtist(user._id, "stranger", "Stranger");
    const list = await listUntrackedArtists(user._id);
    expect(list.map((a) => [a.artistId, a.inLibrary])).toEqual([
      ["known", true],
      ["stranger", false],
    ]);
  });
});
