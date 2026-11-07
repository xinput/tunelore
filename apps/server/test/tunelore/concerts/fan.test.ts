import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { fanStats } from "../../../src/tunelore/concerts/fan";
import { ConcertEventModel, ConcertModel } from "../../../src/tunelore/models";
import { knownTrack, playTrack, useMemoryMongo } from "../helpers";
import { eventDoc } from "./fixtures";

useMemoryMongo();

const bill = (...names: string[]) => ({
  artists: names.map((name) => ({ name, mbid: "", headliner: false })),
});
const day = (d: number) => new Date(Date.UTC(2015, 2, d, 20));

describe("fanStats", () => {
  it("tells the story of the act on the bill played most", async () => {
    const owner = new Types.ObjectId();
    await knownTrack("t1", "Low Tide", "a1", "Ghost Harbor");
    await knownTrack("t2", "Northern Lights", "a1", "Ghost Harbor");
    await knownTrack("t3", "Static", "a2", "Velvet Static");
    await playTrack(owner, "t2", "a1", [day(5), day(6), day(7), day(8)]);
    await playTrack(owner, "t1", "a1", [day(3), day(9)]);
    await playTrack(owner, "t3", "a2", [day(1), day(2)]);

    expect(
      await fanStats(owner, bill("Velvet Static", "Ghost Harbor")),
    ).toEqual({
      artist: "Ghost Harbor",
      plays: 6,
      seenLive: 0,
      firstPlay: { date: day(3).toISOString(), track: "Low Tide" },
      topTrack: { name: "Northern Lights", plays: 4 },
    });
  });

  it("matches names ignoring case and accents", async () => {
    const owner = new Types.ObjectId();
    await knownTrack("t1", "Halo", "b1", "Beyoncé");
    await playTrack(owner, "t1", "b1", [1, 2, 3, 4, 5].map(day));

    expect((await fanStats(owner, bill("BEYONCE")))?.artist).toBe("Beyoncé");
  });

  it("is null below the play threshold or without a match", async () => {
    const owner = new Types.ObjectId();
    await knownTrack("t1", "Low Tide", "a1", "Ghost Harbor");
    await playTrack(owner, "t1", "a1", [1, 2, 3, 4].map(day));

    expect(await fanStats(owner, bill("Ghost Harbor"))).toBeNull();
    expect(await fanStats(owner, bill("Someone Else"))).toBeNull();
    expect(await fanStats(owner, bill())).toBeNull();
  });

  it("only counts the user's own plays", async () => {
    const owner = new Types.ObjectId();
    await knownTrack("t1", "Low Tide", "a1", "Ghost Harbor");
    await playTrack(new Types.ObjectId(), "t1", "a1", [1, 2, 3, 4, 5].map(day));

    expect(await fanStats(owner, bill("Ghost Harbor"))).toBeNull();
  });
});

describe("fanStats seenLive", () => {
  it("counts the concerts of the act the user went to", async () => {
    const owner = new Types.ObjectId();
    await knownTrack("t1", "Low Tide", "a1", "Ghost Harbor");
    await playTrack(owner, "t1", "a1", [1, 2, 3, 4, 5].map(day));
    for (const [key, status] of [
      ["eventim:1", "completed"],
      ["eventim:2", "completed"],
      ["eventim:3", "planning"],
    ] as const) {
      await ConcertEventModel.create(
        eventDoc(key, {
          artists: [{ name: "Ghost Harbor", mbid: "", headliner: true }],
        }),
      );
      await ConcertModel.create({ userId: owner, eventKey: key, status });
    }

    expect((await fanStats(owner, bill("Ghost Harbor")))?.seenLive).toBe(2);
  });
});
