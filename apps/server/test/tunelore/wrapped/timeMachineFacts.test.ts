import { describe, expect, it } from "vitest";

import {
  pickYearFact,
  type YearFactInput,
} from "../../../src/tunelore/wrapped/timeMachineFacts";

const base: YearFactInput = {
  topArtist: { name: "A", ms: 0 },
  topSong: null,
  topAlbum: null,
  bestNewFind: null,
  foundPlaysSince: null,
  topArtistPeak: false,
  topSongPlaysNow: 0,
  topArtistMsNow: 3_600_000,
};

describe("pickYearFact", () => {
  it("found at 500 plays, not at 499", () => {
    const c = { ...base, bestNewFind: { name: "N" } };
    expect(pickYearFact({ ...c, foundPlaysSince: 499 }, null).kind).toBe(
      "minutes",
    );
    expect(pickYearFact({ ...c, foundPlaysSince: 500 }, null)).toEqual({
      kind: "found",
      artistName: "N",
      playsSince: 500,
    });
  });

  it("peakYear when the year was the artist's biggest", () => {
    expect(
      pickYearFact(
        { ...base, topArtist: { name: "A", ms: 42 }, topArtistPeak: true },
        null,
      ),
    ).toEqual({ kind: "peakYear", artistName: "A", ms: 42 });
    expect(pickYearFact(base, null).kind).toBe("minutes");
  });

  it("loop at 60,000,000 ms, not below", () => {
    const song = (ms: number) => ({ name: "S", artistName: "A", ms });
    expect(
      pickYearFact({ ...base, topSong: song(59_999_999) }, null).kind,
    ).toBe("minutes");
    expect(pickYearFact({ ...base, topSong: song(60_000_000) }, null)).toEqual({
      kind: "loop",
      songName: "S",
      artistName: "A",
      ms: 60_000_000,
    });
  });

  it("album at 100 plays, not at 99", () => {
    const album = (plays: number) => ({ name: "Al", artistName: "A", plays });
    expect(pickYearFact({ ...base, topAlbum: album(99) }, null).kind).toBe(
      "minutes",
    );
    expect(pickYearFact({ ...base, topAlbum: album(100) }, null)).toEqual({
      kind: "album",
      albumName: "Al",
      artistName: "A",
      plays: 100,
    });
  });

  it("stillPlaying at 5 plays now, not at 4", () => {
    const c = { ...base, topSong: { name: "S", artistName: "A", ms: 1 } };
    expect(pickYearFact({ ...c, topSongPlaysNow: 4 }, null).kind).toBe(
      "minutes",
    );
    expect(pickYearFact({ ...c, topSongPlaysNow: 5 }, null)).toEqual({
      kind: "stillPlaying",
      songName: "S",
      playsNow: 5,
    });
  });

  it("faded under 3,600,000 ms now, not at it", () => {
    expect(
      pickYearFact({ ...base, topArtistMsNow: 3_600_000 }, null).kind,
    ).toBe("minutes");
    expect(pickYearFact({ ...base, topArtistMsNow: 3_599_999 }, null)).toEqual({
      kind: "faded",
      artistName: "A",
      msNow: 3_599_999,
    });
  });

  it("skips the kind the newer year used", () => {
    const c = {
      ...base,
      topArtistPeak: true,
      topAlbum: { name: "Al", artistName: "A", plays: 100 },
    };
    expect(pickYearFact(c, null).kind).toBe("peakYear");
    expect(pickYearFact(c, "peakYear").kind).toBe("album");
  });

  it("minutes is used even if the previous year used it", () => {
    expect(pickYearFact(base, "minutes")).toEqual({ kind: "minutes" });
  });
});
