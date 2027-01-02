import { describe, expect, it } from "vitest";

import {
  type ManualInput,
  manualKey,
  probableSetlist,
} from "../../../src/tunelore/concerts/manual";
import { fromManual } from "../../../src/tunelore/concerts/snapshot";
import {
  addProbableSetlists,
  editManualEvent,
  upsertEvent,
} from "../../../src/tunelore/concerts/store";
import type { ConcertEvent } from "../../../src/tunelore/concerts/types";
import { ConcertEventModel, ConcertModel } from "../../../src/tunelore/models";
import { makeUser, useMemoryMongo } from "../helpers";
import { eventDoc } from "./fixtures";

useMemoryMongo();

const CA = "https://www.concertarchives.org/concerts/underground-festival-2010";
const AA_URL =
  "https://www.setlist.fm/setlist/asking-alexandria/2010/wedgewood-rooms-portsmouth-england-53d17ba9.html";

function input(o: Partial<ManualInput> = {}): ManualInput {
  return {
    title: "Underground 2010",
    date: "2010-04-14",
    venueName: "Underground",
    city: "Cologne",
    isFestival: false,
    artists: [
      { name: "Asking Alexandria", headliner: false },
      { name: "Dance Gavin Dance", headliner: false },
    ],
    sourceUrl: CA,
    probableSetlists: [
      {
        act: "Asking Alexandria",
        date: "2010-04-27",
        url: AA_URL,
        songs: ["A Prophecy"],
      },
    ],
    ...o,
  };
}

describe("manualKey", () => {
  it("uses the concertarchives slug", () => {
    expect(manualKey(CA)).toBe("manual:ca-underground-festival-2010");
  });

  it("is random without a source", () => {
    expect(manualKey(undefined)).toMatch(/^manual:[0-9a-f]{12}$/);
    expect(manualKey(undefined)).not.toBe(manualKey(undefined));
  });
});

describe("probableSetlist", () => {
  it("stores the closest setlist as probable", () => {
    const p = probableSetlist({
      act: "Asking Alexandria",
      date: "2010-04-27",
      url: AA_URL,
      songs: ["A Prophecy"],
    });
    expect(p.setlist_id).toBe("53d17ba9");
    expect(p.probable).toBe(true);
    expect(p.last_updated).toBe("");
    expect(p.date).toBe("2010-04-27");
    expect(p.venue_id).toBe("");
    expect(p.sets).toEqual([
      {
        name: "",
        encore: 0,
        songs: [
          {
            name: "A Prophecy",
            cover: null,
            with: null,
            tape: false,
            info: "",
          },
        ],
      },
    ]);
  });
});

describe("fromManual", () => {
  it("marks the first act headliner when none is marked", () => {
    const s = fromManual(input(), "manual:ca-underground-festival-2010");
    expect(s.source).toBe("manual");
    expect(s.sourceId).toBe("ca-underground-festival-2010");
    expect(s.sourceUrl).toBe(CA);
    expect(s.eventimListed).toBe(false);
    expect(s.artists.map((a) => a.headliner)).toEqual([true, false]);
    expect(s.setlists["Asking Alexandria"]?.probable).toBe(true);
  });

  it("keeps only the first marked headliner", () => {
    const s = fromManual(
      input({
        artists: [
          { name: "A", headliner: false },
          { name: "B", headliner: true },
          { name: "C", headliner: true },
        ],
      }),
      "manual:x",
    );
    expect(s.artists.map((a) => a.headliner)).toEqual([false, true, false]);
  });

  it("drops an end date equal to the date", () => {
    const s = fromManual(input({ endDate: "2010-04-14" }), "manual:x");
    expect(s.endDate).toBeNull();
  });
});

describe("addProbableSetlists", () => {
  it("adds missing acts only", async () => {
    await upsertEvent(fromManual(input(), "manual:k"));
    const other = probableSetlist({
      act: "Asking Alexandria",
      date: "2010-05-01",
      url: AA_URL,
      songs: ["Other"],
    });
    const dgd = probableSetlist({
      act: "Dance Gavin Dance",
      date: "2010-04-16",
      url: "https://www.setlist.fm/setlist/dance-gavin-dance/2010/live-forum-milan-italy-33d4fc1d.html",
      songs: ["Carl Barker"],
    });
    await addProbableSetlists("manual:k", {
      "Asking Alexandria": other,
      "Dance Gavin Dance": dgd,
    });
    const e = await ConcertEventModel.findOne({ key: "manual:k" }).lean();
    expect(e!.setlists["Asking Alexandria"]!.date).toBe("2010-04-27");
    expect(e!.setlists["Dance Gavin Dance"]!.setlist_id).toBe("33d4fc1d");
  });
});

describe("editManualEvent", () => {
  const edit = {
    title: "Renamed",
    date: "2010-04-15",
    venueName: "Underground",
    city: "Köln",
    isFestival: true,
    artists: [{ name: "Dance Gavin Dance", headliner: true }],
  };

  it("is not-found for an unknown key", async () => {
    expect(await editManualEvent("manual:nope", edit)).toBe("not-found");
  });

  it("is not-manual for other sources", async () => {
    await ConcertEventModel.create(eventDoc("setlistfm:v_2010-04-14"));
    expect(await editManualEvent("setlistfm:v_2010-04-14", edit)).toBe(
      "not-manual",
    );
  });

  it("replaces details, drops probable setlists of removed acts", async () => {
    const real = {
      ...probableSetlist({
        act: "Dance Gavin Dance",
        date: "2010-04-14",
        url: AA_URL,
        songs: ["Real"],
      }),
      probable: undefined,
      last_updated: "2026-01-01T00:00:00.000+0000",
    };
    await upsertEvent({
      ...fromManual(input(), "manual:k"),
      setlistfmVenueId: "v1",
    });
    await ConcertEventModel.updateOne(
      { key: "manual:k" },
      { $set: { "setlists.Dance Gavin Dance": real } },
    );
    const e = (await editManualEvent("manual:k", {
      ...edit,
      date: "2010-04-14",
      endDate: "2010-04-15",
    })) as ConcertEvent;
    expect(e.title).toBe("Renamed");
    expect(e.endDate).toBe("2010-04-15");
    expect(e.city).toBe("Köln");
    expect(e.isFestival).toBe(true);
    expect(e.setlistfmVenueId).toBe("");
    expect(Object.keys(e.setlists)).toEqual(["Dance Gavin Dance"]);
    expect(e.artists).toEqual([
      { name: "Dance Gavin Dance", mbid: "", headliner: true },
    ]);
  });

  it.each([
    ["date", { date: "2010-04-15" }],
    ["venue", { venueName: "Live Music Hall" }],
    ["city", { city: "Erlangen" }],
  ])(
    "a changed %s drops the setlists and acts of the old show",
    async (_, change) => {
      const real = (act: string) => ({
        ...probableSetlist({
          act,
          date: "2010-04-14",
          url: AA_URL,
          songs: ["S"],
        }),
        probable: undefined,
        venue_id: "v1",
      });
      const base = fromManual(input(), "manual:k");
      await upsertEvent({
        ...base,
        setlistfmVenueId: "v1",
        artists: [
          ...base.artists,
          { name: "Support", mbid: "m1", headliner: false },
        ],
        setlists: {
          ...base.setlists,
          "Dance Gavin Dance": real("Dance Gavin Dance"),
          Support: real("Support"),
        },
      });
      await ConcertEventModel.updateOne(
        { key: "manual:k" },
        { $set: { setlistsCheckedAt: new Date() } },
      );
      const artists = [...base.artists, { name: "Support", headliner: false }];
      const same = { ...edit, date: "2010-04-14", city: "Cologne", artists };

      // Another title changes nothing, and the added act stays known as such
      const renamed = (await editManualEvent("manual:k", same)) as ConcertEvent;
      expect(Object.keys(renamed.setlists)).toHaveLength(3);
      expect(renamed.artists.map((a) => a.mbid)).toEqual(["", "", "m1"]);

      const e = (await editManualEvent("manual:k", {
        ...same,
        ...change,
      })) as ConcertEvent;
      expect(Object.keys(e.setlists)).toEqual(["Asking Alexandria"]);
      expect(e.artists.map((a) => a.name)).toEqual([
        "Asking Alexandria",
        "Dance Gavin Dance",
      ]);
      expect(e.setlistfmVenueId).toBe("");
      expect(e.setlistsCheckedAt).toBeNull();
    },
  );

  it("keeps setlists of acts named with dots or dollars", async () => {
    await upsertEvent(fromManual(input(), "manual:k"));
    const p = (act: string) =>
      probableSetlist({ act, date: "2010-04-20", url: AA_URL, songs: ["S"] });
    await addProbableSetlists("manual:k", {
      "Mr. Bungle": p("Mr. Bungle"),
      $uicideboy$: p("$uicideboy$"),
    });
    const e = (await editManualEvent("manual:k", {
      ...edit,
      artists: [
        { name: "Mr. Bungle", headliner: true },
        { name: "$uicideboy$", headliner: false },
      ],
    })) as ConcertEvent;
    expect(Object.keys(e.setlists).sort()).toEqual([
      "$uicideboy$",
      "Mr. Bungle",
    ]);
  });

  it("moves the tracked entries with the date", async () => {
    const user = await makeUser({
      settings: {
        timezone: "America/New_York",
        dateFormat: "default",
      } as never,
    });
    const event = (await upsertEvent(
      fromManual(input({ endDate: "2010-04-15" }), "manual:k"),
    )) as ConcertEvent;
    const start = new Date("2010-04-15T00:00:00Z"); // 20:00 in New York
    const end = new Date("2010-04-16T03:00:00Z"); // 23:00 on the last day
    await ConcertModel.create([
      {
        userId: user._id,
        eventKey: event.key,
        status: "completed",
        startDate: start,
        endDate: end,
      },
      { userId: user._id, eventKey: event.key, status: "planning" },
    ]);
    await editManualEvent("manual:k", {
      ...edit,
      date: "2010-04-20",
      endDate: "2010-04-22",
    });
    const [done, planned] = await ConcertModel.find({ eventKey: event.key })
      .sort({ status: 1 })
      .lean();
    expect(done!.startDate).toEqual(new Date("2010-04-21T00:00:00Z"));
    expect(done!.endDate).toEqual(new Date("2010-04-23T03:00:00Z"));
    expect(planned!.startDate).toBeNull();
  });

  it("keeps the setlist.fm venue when date and venue are unchanged", async () => {
    await upsertEvent({
      ...fromManual(input(), "manual:k"),
      setlistfmVenueId: "v1",
    });
    const e = (await editManualEvent("manual:k", {
      ...edit,
      date: "2010-04-14",
    })) as ConcertEvent;
    expect(e.setlistfmVenueId).toBe("v1");
  });
});
