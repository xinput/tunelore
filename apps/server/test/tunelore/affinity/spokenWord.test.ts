import { describe, expect, it } from "vitest";

import {
  isSpokenWord,
  isSpokenWordAlbum,
  isSpokenWordArtist,
  withoutSpokenWord,
} from "../../../src/tunelore/affinity/spokenWord";

const row = (track: string, album = "Album", genres: string[] = []) => ({
  track: { name: track },
  album: { name: album },
  artist: { genres },
});

describe("isSpokenWord", () => {
  it.each([
    row("Kapitel 12 - Die Höhle"),
    row("Teil 3 - Der Fluch"),
    row("Die drei ??? - Kapitel 4.2"),
    row("Chapter 7"),
    row("Episode 41: Interview"),
    row("Das Ende", "Folge 225: Die drei ??? und der Fluch"),
    row("Das Ende", "Der Schwarm (ungekürzt)"),
    row("Das Ende", "Harry Potter (Unabridged)"),
    row("Das Ende", "Album", ["hörspiel"]),
    row("Das Ende", "Album", ["german audiobook"]),
    row("Das Ende", "Album", ["spoken word"]),
  ])("detects %o", (r) => {
    expect(isSpokenWord(r)).toBe(true);
  });

  it.each([
    row("Bohemian Rhapsody", "A Night at the Opera", ["classic rock"]),
    row("Chapter Four", "Album"),
    row("Episode", "Album"),
    row("Teilzeit", "Album"),
    row("Folgen", "Album"),
    row("Blue Monday", "Substance", []),
  ])("keeps %o", (r) => {
    expect(isSpokenWord(r)).toBe(false);
  });

  it("works without genres", () => {
    expect(
      isSpokenWord({
        track: { name: "Song" },
        album: { name: "A" },
        artist: {},
      }),
    ).toBe(false);
  });

  it("checks albums by album name and artist genre only", () => {
    expect(
      isSpokenWordAlbum({
        album: { name: "Der Schwarm (ungekürzt)" },
        artist: {},
      }),
    ).toBe(true);
    expect(
      isSpokenWordAlbum({
        album: { name: "Kapitel 1" },
        artist: { genres: ["pop"] },
      }),
    ).toBe(false);
  });

  it("checks artists by genre", () => {
    expect(isSpokenWordArtist({ genres: ["kinderhörspiel"] })).toBe(true);
    expect(isSpokenWordArtist({ genres: ["german pop"] })).toBe(false);
    expect(isSpokenWordArtist({})).toBe(false);
  });

  it("keeps the first nb rows that are not spoken word", () => {
    const rows = [
      row("Kapitel 1"),
      row("Song A"),
      row("Kapitel 2"),
      row("Song B"),
      row("Song C"),
    ];
    expect(
      withoutSpokenWord(rows, isSpokenWord, 2).map((r) => r.track.name),
    ).toEqual(["Song A", "Song B"]);
  });
});
