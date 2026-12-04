import type { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import type { User } from "../../../src/database/schemas/user";
import { yearRange } from "../../../src/tunelore/wrapped/period";
import {
  pickSongFact,
  songFacts,
} from "../../../src/tunelore/wrapped/songFacts";
import { makeUser, playTrack, useMemoryMongo } from "../helpers";

useMemoryMongo();

const TZ = "Europe/Berlin";
const NOW = new Date("2026-10-10T12:00:00Z");
const range = yearRange(2026, TZ, NOW);

const berlinUser = (): Promise<User> =>
  makeUser({
    settings: { timezone: TZ, dateFormat: "default" } as User["settings"],
  });

const playAt = (user: User, id: string, ...isos: string[]) =>
  playTrack(
    user._id as Types.ObjectId,
    id,
    "a1",
    isos.map((i) => new Date(i)),
  );

const base = { streak: 1, maxDay: { plays: 1, date: "2026-05-01" }, plays: 7 };

describe("pickSongFact", () => {
  it("prefers a streak of 5 days", () => {
    expect(
      pickSongFact(
        { ...base, streak: 5, firstEver: new Date("2026-03-10T10:00:00Z") },
        2026,
        TZ,
      ),
    ).toEqual({ kind: "streak", days: 5 });
  });

  it("falls to the busiest day when the streak is short", () => {
    expect(
      pickSongFact(
        {
          ...base,
          streak: 4,
          maxDay: { plays: 10, date: "2026-06-02" },
          firstEver: new Date("2026-03-10T10:00:00Z"),
        },
        2026,
        TZ,
      ),
    ).toEqual({ kind: "oneDay", plays: 10, date: "2026-06-02" });
  });

  it("uses the first-ever month when it is local March of the year", () => {
    expect(
      pickSongFact(
        { ...base, firstEver: new Date("2026-03-10T10:00:00Z") },
        2026,
        TZ,
      ),
    ).toEqual({ kind: "firstMonth", month: 3 });
  });

  it("reads the month in the timezone, not UTC", () => {
    // 23:30Z on 28 Feb is 00:30 on 1 March in Berlin.
    expect(
      pickSongFact(
        { ...base, firstEver: new Date("2026-02-28T23:30:00Z") },
        2026,
        TZ,
      ),
    ).toEqual({ kind: "firstMonth", month: 3 });
  });

  it("returns total for a first play in January", () => {
    expect(
      pickSongFact(
        { ...base, firstEver: new Date("2026-01-10T10:00:00Z") },
        2026,
        TZ,
      ),
    ).toEqual({ kind: "total", plays: 7 });
  });

  it("returns total for a first play in an earlier year", () => {
    expect(
      pickSongFact(
        { ...base, firstEver: new Date("2024-06-10T10:00:00Z") },
        2026,
        TZ,
      ),
    ).toEqual({ kind: "total", plays: 7 });
  });
});

describe("songFacts", () => {
  it("returns [] for no ids", async () => {
    const user = await berlinUser();
    expect(await songFacts(user, [], range.start, range.end)).toEqual([]);
  });

  it("counts a streak of local days across the DST change", async () => {
    const user = await berlinUser();
    await playAt(
      user,
      "t1",
      "2026-03-27T21:30:00Z",
      "2026-03-28T21:30:00Z",
      "2026-03-29T21:30:00Z",
      "2026-03-30T10:00:00Z",
      "2026-03-31T10:00:00Z",
    );
    const [r] = await songFacts(user, ["t1"], range.start, range.end);
    expect(r).toEqual({ id: "t1", fact: { kind: "streak", days: 5 } });
  });

  it("finds the busiest local day", async () => {
    const user = await berlinUser();
    await playAt(user, "t1", "2026-05-01T10:00:00Z");
    await playAt(
      user,
      "t1",
      ...Array.from({ length: 10 }, (_, i) => `2026-06-02T${10 + i}:00:00Z`),
    );
    const [r] = await songFacts(user, ["t1"], range.start, range.end);
    expect(r!.fact).toEqual({ kind: "oneDay", plays: 10, date: "2026-06-02" });
  });

  it("looks at all history for the first play, not just the year", async () => {
    const user = await berlinUser();
    await playAt(user, "t1", "2025-06-10T10:00:00Z", "2026-03-10T10:00:00Z");
    await playAt(user, "t2", "2026-03-10T10:00:00Z");
    const r = await songFacts(user, ["t1", "t2"], range.start, range.end);
    expect(r[0]!.fact).toEqual({ kind: "total", plays: 1 });
    expect(r[1]!.fact).toEqual({ kind: "firstMonth", month: 3 });
  });

  it("keeps the order of the ids and caps at 3", async () => {
    const user = await berlinUser();
    for (const id of ["t1", "t2", "t3", "t4"]) {
      await playAt(user, id, "2026-03-10T10:00:00Z");
    }
    const r = await songFacts(
      user,
      ["t3", "t1", "t4", "t2"],
      range.start,
      range.end,
    );
    expect(r.map((x) => x.id)).toEqual(["t3", "t1", "t4"]);
  });
});
