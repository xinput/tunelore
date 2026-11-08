import { describe, expect, it } from "vitest";

import { isSpokenWord } from "../../../src/tunelore/affinity/spokenWord";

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
});
