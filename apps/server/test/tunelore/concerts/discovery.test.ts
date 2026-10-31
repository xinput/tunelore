import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { applyDiscovery } from "../../../src/tunelore/concerts/discovery";
import { ConcertEventModel, ConcertModel } from "../../../src/tunelore/models";
import { eventFixture, useMemoryMongo } from "../helpers";
import { eventDoc } from "./fixtures";

useMemoryMongo();

const NOW = new Date("2026-11-01T12:00:00Z");

async function tracked(key: string, date = "2026-12-01") {
  await ConcertEventModel.create(
    eventDoc(key, { date, time: "20:00", venueName: "Old Hall" }),
  );
  await ConcertModel.create({
    userId: new Types.ObjectId(),
    eventKey: key,
    status: "planning",
  });
}

describe("applyDiscovery", () => {
  it("updates date, time and venue of a tracked event", async () => {
    await tracked("eventim:77");
    const r = await applyDiscovery(
      [
        eventFixture("ev_77_korn", {
          provider: "eventim",
          datetime: "2026-12-02T19:30:00",
          venueName: "New Hall",
          venueCity: "Köln",
        }),
      ],
      [],
      NOW,
    );
    expect(r).toEqual({ updated: 1, delisted: 0 });
    const e = (await ConcertEventModel.findOne({ key: "eventim:77" }).lean())!;
    expect(e).toMatchObject({
      date: "2026-12-02",
      time: "19:30",
      venueName: "New Hall",
      city: "Köln",
    });
  });

  it("delists only events whose rows a clean search dropped", async () => {
    await tracked("eventim:77");
    await tracked("eventim:88");
    const r = await applyDiscovery([], ["ev_77_korn"], NOW);
    expect(r.delisted).toBe(1);
    expect(
      (await ConcertEventModel.findOne({ key: "eventim:77" }).lean())!
        .eventimListed,
    ).toBe(false);
    expect(
      (await ConcertEventModel.findOne({ key: "eventim:88" }).lean())!
        .eventimListed,
    ).toBe(true);
  });

  it("skipped sync never delists", async () => {
    await tracked("eventim:77");
    expect(await applyDiscovery([], [], NOW)).toEqual({
      updated: 0,
      delisted: 0,
    });
    expect(
      (await ConcertEventModel.findOne({ key: "eventim:77" }).lean())!
        .eventimListed,
    ).toBe(true);
  });

  it("a listed event comes back", async () => {
    await tracked("eventim:77");
    await ConcertEventModel.updateOne(
      { key: "eventim:77" },
      { $set: { eventimListed: false } },
    );
    await applyDiscovery(
      [
        eventFixture("ev_77_x", {
          provider: "eventim",
          datetime: "2026-12-01T20:00:00",
        }),
      ],
      [],
      NOW,
    );
    expect(
      (await ConcertEventModel.findOne({ key: "eventim:77" }).lean())!
        .eventimListed,
    ).toBe(true);
  });

  it("leaves past events alone", async () => {
    await tracked("eventim:77", "2026-10-01");
    expect(await applyDiscovery([], ["ev_77_korn"], NOW)).toEqual({
      updated: 0,
      delisted: 0,
    });
  });
});
