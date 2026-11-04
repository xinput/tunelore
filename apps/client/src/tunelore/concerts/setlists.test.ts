import { describe, expect, it } from "vitest";

import type { ParsedSetlistDto } from "../types";
import { groupSetlists } from "./setlists";

function sl(
  date: string,
  venueId: string,
  venue: string,
  songs: string[],
): ParsedSetlistDto {
  return {
    setlist_id: `${venueId}-${date}`,
    url: "",
    tour: "",
    date,
    venue_id: venueId,
    venue_name: venue,
    last_updated: "",
    sets: [
      {
        name: "",
        encore: 0,
        songs: songs.map((name) => ({
          name,
          cover: null,
          with: null,
          tape: false,
          info: "",
        })),
      },
    ],
  };
}

describe("groupSetlists", () => {
  it("groups a festival by day, then stage, then act", () => {
    const groups = groupSetlists(
      {
        Slipknot: sl("2026-06-05", "s1", "Utopia Stage", ["Duality"]),
        Architects: sl("2026-06-05", "s2", "Mandora Stage", ["Doomsday"]),
        "Architects · 2026-06-06": sl("2026-06-06", "s2", "Mandora Stage", [
          "Animals",
        ]),
        Hidden: sl("2026-06-06", "s3", "Orbit Stage", ["X"]),
      },
      ["s3"],
    );
    expect(groups.map((g) => g.day)).toEqual(["2026-06-05", "2026-06-06"]);
    expect(groups[0]!.stages.map((s) => s.venue)).toEqual([
      "Mandora Stage",
      "Utopia Stage",
    ]);
    expect(groups[1]!.stages).toHaveLength(1);
    expect(groups[1]!.stages[0]!.acts[0]).toMatchObject({ name: "Architects" });
  });

  it("puts a single show in one day and one stage", () => {
    const groups = groupSetlists(
      {
        Rammstein: sl("2024-07-31", "v", "Arena", ["Engel"]),
        ABÉLARD: sl("2024-07-31", "v", "Arena", []),
      },
      [],
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]!.stages).toHaveLength(1);
    expect(groups[0]!.stages[0]!.acts.map((a) => a.name)).toEqual([
      "Rammstein",
      "ABÉLARD",
    ]);
  });

  it("shows probable setlists on the event's day, marked", () => {
    const real = sl("2010-04-14", "v1", "Underground", ["Real"]);
    const groups = groupSetlists(
      {
        "Asking Alexandria": {
          ...sl("2010-04-27", "", "", ["A Prophecy"]),
          probable: true,
        },
        "Dance Gavin Dance": {
          ...sl("2010-04-16", "", "", ["Carl Barker"]),
          probable: true,
        },
        "In Fear": real,
      },
      [],
      "2010-04-14",
    );
    expect(groups.map((g) => g.day)).toEqual(["2010-04-14"]);
    const acts = groups[0]!.stages.flatMap((st) => st.acts);
    expect(acts.map((a) => [a.name, a.probable, a.date]).sort()).toEqual([
      ["Asking Alexandria", true, "2010-04-27"],
      ["Dance Gavin Dance", true, "2010-04-16"],
      ["In Fear", false, "2010-04-14"],
    ]);
  });
});
