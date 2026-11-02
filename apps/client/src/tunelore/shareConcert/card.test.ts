import { describe, expect, it } from "vitest";

import { fitBox } from "../shareSong/artwork";
import type { ConcertListItemDto, ParsedSetlistDto } from "../types";
import {
  concertFileName,
  concertNumber,
  countdown,
  goingStyles,
  signSize,
  marquee,
  runningOrder,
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

  it("counts the concerts the user went to, oldest first", () => {
    const past = [
      item("c", "2026-10-02"),
      item("x", "2026-09-01", "dropped"),
      item("b", "2025-05-01"),
      item("a", "2024-01-01"),
    ];
    expect(concertNumber(past, "c")).toBe(3);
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
    item("a", "2025-01-01", "completed"),
    item("b", "2025-06-01", "completed"),
    item("x", "2025-09-01", "dropped"),
  ];

  it("counts the shows gone to and the ones ahead of it", () => {
    const upcoming = [
      item("late", "2027-03-01"),
      item("skip", "2026-12-01", "dropped"),
      item("soon", "2026-11-14"),
    ];
    expect(upcomingNumber({ past, upcoming }, "soon")).toBe(3);
    expect(upcomingNumber({ past, upcoming }, "late")).toBe(4);
  });

  it("is null for a show the user has not added", () => {
    expect(upcomingNumber({ past, upcoming: [] }, "soon")).toBeNull();
  });
});

const artist = (name: string, headliner: boolean) => ({
  name,
  mbid: "",
  headliner,
});

describe("runningOrder", () => {
  it("puts the support acts before the headliner", () => {
    const e = {
      isFestival: false,
      artists: [artist("Ghost Harbor", true), artist("Velvet Static", false)],
    };
    expect(runningOrder(e)).toEqual([
      { name: "Velvet Static", headliner: false },
      { name: "Ghost Harbor", headliner: true },
    ]);
  });

  it("makes the last act the headliner when none is marked", () => {
    const e = {
      isFestival: false,
      artists: [artist("One", false), artist("Two", false)],
    };
    expect(runningOrder(e)?.map((a) => a.headliner)).toEqual([false, true]);
  });

  it("skips festivals and long bills", () => {
    const five = ["a", "b", "c", "d", "e"].map((n) => artist(n, false));
    expect(
      runningOrder({ isFestival: true, artists: five.slice(0, 2) }),
    ).toBeNull();
    expect(runningOrder({ isFestival: false, artists: five })).toBeNull();
    expect(runningOrder({ isFestival: false, artists: [] })).toBeNull();
  });
});

describe("goingStyles", () => {
  it("offers the running order only when it fits", () => {
    const one = [artist("Ghost Harbor", true)];
    expect(goingStyles({ isFestival: false, artists: one })).toEqual([
      "countdown",
      "ticket",
      "marquee",
      "lineup",
    ]);
    expect(goingStyles({ isFestival: true, artists: one })).not.toContain(
      "lineup",
    );
  });
});

describe("marquee", () => {
  const base = {
    title: "Ghost Harbor – Lowlight Tour",
    isFestival: false,
    artists: [
      artist("Ghost Harbor", true),
      artist("Velvet Static", false),
      artist("Paper Moths", false),
      artist("Late Act", false),
    ],
  };

  it("names the headliner and up to two support acts", () => {
    expect(marquee({ ...base, date: "2026-11-01" }, now)).toEqual({
      day: "Tonight",
      headline: "Ghost Harbor",
      size: 42,
      support: ["Velvet Static", "Paper Moths"],
    });
  });

  it("says Tomorrow the day before", () => {
    expect(marquee({ ...base, date: "2026-11-02" }, now).day).toBe("Tomorrow");
  });

  it("uses the festival name without support acts", () => {
    const m = marquee({ ...base, isFestival: true, date: "2026-11-01" }, now);
    expect(m.headline).toBe(base.title);
    expect(m.support).toEqual([]);
  });
});

describe("signSize", () => {
  it("shrinks the letters until the longest word fits", () => {
    expect(signSize("Ghost Harbor")).toBe(42);
    expect(signSize("The Extraordinarily Long Named Orchestra")).toBe(24);
    expect(signSize("Supercalifragilisticexpialidocious")).toBe(18);
  });
});
