import { describe, expect, it } from "vitest";

import { fitBox } from "../shareSong/artwork";
import type { ConcertListItemDto, ParsedSetlistDto } from "../types";
import {
  concertFileName,
  concertNumber,
  countdown,
  chance,
  fanSince,
  ordinal,
  setlistTeaser,
  upcomingNumber,
} from "./card";

const now = new Date(2026, 10, 1, 9, 0);
const event = (date: string) => ({ date, endDate: null });

describe("countdown", () => {
  it("fills the week bar as the day comes closer", () => {
    expect(countdown(event("2026-11-06"), now)).toEqual({
      value: "5",
      label: "days to go",
      filled: 2,
    });
  });

  it("uses the singular for one day", () => {
    expect(countdown(event("2026-11-02"), now)).toEqual({
      value: "1",
      label: "day to go",
      filled: 6,
    });
  });

  it("hides the bar more than a week out", () => {
    expect(countdown(event("2026-11-21"), now).filled).toBeNull();
  });

  it("says Tonight on the day", () => {
    expect(countdown(event("2026-11-01"), now)).toEqual({
      value: null,
      label: "Tonight",
      filled: 7,
    });
  });
});

const song = (name: string, tape = false) => ({
  name,
  cover: null,
  with: null,
  tape,
  info: "",
});

function setlist(sets: ParsedSetlistDto["sets"]): ParsedSetlistDto {
  return {
    setlist_id: "1",
    url: "",
    tour: "",
    date: "2026-10-02",
    venue_id: "v",
    venue_name: "E-Werk",
    last_updated: "",
    sets,
  };
}

describe("setlistTeaser", () => {
  const artists = [
    { name: "Lumen Drift", mbid: "", headliner: false },
    { name: "Glass Harbor", mbid: "", headliner: true },
  ];

  it("shows the headliner's first songs, the rest as a count, and the last encore song", () => {
    const setlists = {
      "Lumen Drift": setlist([
        { name: "", encore: 0, songs: [song("Support")] },
      ]),
      "Glass Harbor": setlist([
        {
          name: "",
          encore: 0,
          songs: [song("Intro", true), song("A"), song("B"), song("C")],
        },
        { name: "", encore: 1, songs: [song("D"), song("E")] },
      ]),
    };
    expect(setlistTeaser({ isFestival: false, artists, setlists })).toEqual({
      songs: ["A", "B", "C"],
      more: 2,
      encoreLast: "E",
    });
  });

  it("is null for festivals and shows without a setlist", () => {
    expect(
      setlistTeaser({ isFestival: false, artists, setlists: {} }),
    ).toBeNull();
    expect(
      setlistTeaser({
        isFestival: true,
        artists,
        setlists: { "Glass Harbor": setlist([]) },
      }),
    ).toBeNull();
  });
});

describe("concertNumber", () => {
  const item = (
    key: string,
    date: string,
    status: ConcertListItemDto["entry"]["status"] = "completed",
  ) => ({ entry: { status }, event: { key, date } }) as ConcertListItemDto;

  it("counts the concerts the user went to that year, oldest first", () => {
    const past = [
      item("c", "2026-10-02"),
      item("x", "2026-09-01", "dropped"),
      item("b", "2026-05-01"),
      item("a", "2025-12-30"),
    ];
    expect(concertNumber(past, "c")).toBe(2);
    expect(concertNumber(past, "b")).toBe(1);
    expect(concertNumber(past, "a")).toBe(1);
  });

  it("is null for a concert the user did not go to", () => {
    expect(concertNumber([item("x", "2026-09-01", "dropped")], "x")).toBeNull();
  });
});

describe("concertFileName", () => {
  it("names the image after the concert", () => {
    expect(concertFileName("Glass Harbor – Tides Europe!")).toBe(
      "tunelore-concert-glass-harbor-tides-europe.png",
    );
  });
});

describe("fitBox", () => {
  const max = { width: 240, height: 260, radius: 12 };

  it("keeps a portrait poster whole at the full height", () => {
    expect(fitBox(max, 600, 800)).toEqual({
      width: 195,
      height: 260,
      radius: 12,
    });
  });

  it("keeps a landscape poster whole at the full width", () => {
    expect(fitBox(max, 1600, 900)).toEqual({
      width: 240,
      height: 135,
      radius: 12,
    });
  });

  it("fits a square poster to the narrower side", () => {
    expect(fitBox(max, 500, 500)).toEqual({
      width: 240,
      height: 240,
      radius: 12,
    });
  });
});

describe("upcomingNumber", () => {
  const item = (
    key: string,
    date: string,
    status: ConcertListItemDto["entry"]["status"] = "planning",
  ) => ({ entry: { status }, event: { key, date } }) as ConcertListItemDto;
  const past = [
    item("old", "2025-06-01", "completed"),
    item("a", "2026-01-01", "completed"),
    item("b", "2026-06-01", "completed"),
    item("x", "2026-09-01", "dropped"),
  ];

  it("counts the shows gone to and the ones ahead of it that year", () => {
    const upcoming = [
      item("late", "2026-12-20"),
      item("skip", "2026-12-01", "dropped"),
      item("soon", "2026-11-14"),
      item("next", "2027-03-01"),
    ];
    expect(upcomingNumber({ past, upcoming }, "soon")).toBe(3);
    expect(upcomingNumber({ past, upcoming }, "late")).toBe(4);
    expect(upcomingNumber({ past, upcoming }, "next")).toBe(1);
  });

  it("is null for a show the user has not added", () => {
    expect(upcomingNumber({ past, upcoming: [] }, "soon")).toBeNull();
  });
});

describe("fanSince", () => {
  it("counts the years from the first play to the show", () => {
    expect(fanSince("2015-03-03T20:00:00Z", "2026-11-14")).toBe(
      "11 years later, live.",
    );
    expect(fanSince("2025-06-01T20:00:00Z", "2026-11-14")).toBe(
      "A year later, live.",
    );
    expect(fanSince("2026-02-01T20:00:00Z", "2026-11-14")).toBe("Now, live.");
  });
});

describe("fanSince with concerts seen", () => {
  it("counts up the times live", () => {
    expect(fanSince("2015-03-03T20:00:00Z", "2026-11-14", 3)).toBe(
      "11 years in, 4th time live.",
    );
    expect(fanSince("2025-06-01T20:00:00Z", "2026-11-14", 1)).toBe(
      "A year in, 2nd time live.",
    );
    expect(fanSince("2026-02-01T20:00:00Z", "2026-11-14", 2)).toBe(
      "3rd time live.",
    );
  });
});

describe("ordinal", () => {
  it("picks the English suffix", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "101st",
      "111th",
    ]);
  });
});

describe("chance", () => {
  it("rounds the share of shows to a percentage", () => {
    expect(chance(9, 10)).toBe("90%");
    expect(chance(2, 3)).toBe("67%");
  });
});
