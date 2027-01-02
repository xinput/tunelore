import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import {
  fromSetlistfmBill,
  type Snapshot,
} from "../../../src/tunelore/concerts/snapshot";
import {
  deleteDroppedEntries,
  deleteEntry,
  getDetail,
  hideStage,
  listMine,
  nameFestival,
  trackConcert,
  unnameFestival,
  updateEntry,
  upsertEvent,
} from "../../../src/tunelore/concerts/store";
import { ConcertEventModel, ConcertModel } from "../../../src/tunelore/models";
import { useMemoryMongo } from "../helpers";
import { fixture } from "./fixtures";

useMemoryMongo();

const TZ = "Europe/Berlin";
const NOW = new Date("2026-11-01T12:00:00Z");

function snap(key: string, date: string, o: Partial<Snapshot> = {}): Snapshot {
  const base = fromSetlistfmBill(
    fixture("setlistfm_event_gelsenkirchen.json").setlist,
  );
  return { ...base, key, sourceId: key.split(":")[1]!, date, ...o };
}

describe("concert store", () => {
  it("trackConcert is idempotent per user+event+start", async () => {
    const u = new Types.ObjectId();
    const a = await trackConcert(
      u,
      snap("setlistfm:v_2026-01-29", "2026-01-29"),
      NOW,
      TZ,
    );
    const b = await trackConcert(
      u,
      snap("setlistfm:v_2026-01-29", "2026-01-29"),
      NOW,
      TZ,
    );
    expect(await ConcertModel.countDocuments()).toBe(1);
    expect(String(b._id)).toBe(String(a._id));
    expect(a.status).toBe("completed");
  });

  it("an upcoming show is tracked as planning without dates", async () => {
    const u = new Types.ObjectId();
    const e = await trackConcert(u, snap("eventim:1", "2026-12-01"), NOW, TZ);
    expect(e).toMatchObject({
      status: "planning",
      startDate: null,
      endDate: null,
    });
  });

  it("upsertEvent keeps the stored snapshot, setlists and poster", async () => {
    const posterId = new Types.ObjectId();
    await upsertEvent(snap("eventim:1", "2026-12-01", { title: "Old" }));
    await ConcertEventModel.updateOne(
      { key: "eventim:1" },
      { $set: { posterId, hiddenVenues: ["x"] } },
    );
    const e = await upsertEvent(
      snap("eventim:1", "2026-12-02", { title: "New", setlists: {} }),
    );
    expect(e.title).toBe("Old");
    expect(String(e.posterId)).toBe(String(posterId));
    expect(e.hiddenVenues).toEqual(["x"]);
    expect(Object.keys(e.setlists)).toEqual(["Rammstein", "ABÉLARD"]);
  });

  it("listMine orders upcoming soonest and past newest", async () => {
    const u = new Types.ObjectId();
    for (const [k, d] of [
      ["eventim:a", "2026-12-20"],
      ["eventim:b", "2026-11-05"],
      ["setlistfm:c", "2025-05-01"],
      ["setlistfm:d", "2026-03-01"],
    ] as const) {
      await trackConcert(u, snap(k, d), NOW, TZ);
    }
    const r = await listMine(u, NOW, TZ);
    expect(r.upcoming.map((i) => i.event.key)).toEqual([
      "eventim:b",
      "eventim:a",
    ]);
    expect(r.past.map((i) => i.event.key)).toEqual([
      "setlistfm:d",
      "setlistfm:c",
    ]);
  });

  it("listMine keeps a running festival in upcoming", async () => {
    const u = new Types.ObjectId();
    await trackConcert(
      u,
      snap("eventim:f", "2026-10-31", {
        endDate: "2026-11-02",
        isFestival: true,
      }),
      new Date("2026-10-20T12:00:00Z"),
      TZ,
    );
    const r = await listMine(u, NOW, TZ);
    expect(r.upcoming).toHaveLength(1);
  });

  it("updateEntry and deleteEntry only touch the user's own entry", async () => {
    const u = new Types.ObjectId();
    const other = new Types.ObjectId();
    const e = await trackConcert(u, snap("eventim:1", "2026-12-01"), NOW, TZ);
    expect(await updateEntry(other, e._id, { notes: "x" })).toBeNull();
    const updated = await updateEntry(u, e._id, {
      status: "completed",
      score: 7.5,
      notes: "meh",
    });
    expect(updated).toMatchObject({
      status: "completed",
      score: 7.5,
      notes: "meh",
    });
    expect(await deleteEntry(other, e._id)).toBe(false);
    expect(await deleteEntry(u, e._id)).toBe(true);
    expect(await ConcertModel.countDocuments()).toBe(0);
  });

  it("deleteDroppedEntries removes entries with the retired dropped status", async () => {
    const u = new Types.ObjectId();
    const keep = await trackConcert(
      u,
      snap("eventim:1", "2026-12-01"),
      NOW,
      TZ,
    );
    await ConcertModel.collection.insertOne({
      userId: u,
      eventKey: "eventim:2",
      status: "dropped",
      startDate: null,
    });
    expect(await deleteDroppedEntries()).toBe(1);
    expect(await ConcertModel.countDocuments()).toBe(1);
    expect(await ConcertModel.exists({ _id: keep._id })).not.toBeNull();
  });

  it("hideStage removes the venue's setlists", async () => {
    const s = snap("eventim:f", "2026-06-05", { isFestival: true });
    s.setlists["ABÉLARD"] = { ...s.setlists["ABÉLARD"]!, venue_id: "stage2" };
    await upsertEvent(s);
    await hideStage("eventim:f", "stage2");
    const e = (await ConcertEventModel.findOne({ key: "eventim:f" }).lean())!;
    expect(e.hiddenVenues).toEqual(["stage2"]);
    expect(Object.keys(e.setlists)).toEqual(["Rammstein"]);
  });

  it("hideStage removes the acts the sync added from that stage only", async () => {
    const s = snap("eventim:f", "2026-06-05", { isFestival: true });
    const on = (venue_id: string) => ({
      ...s.setlists["Rammstein"]!,
      venue_id,
    });
    const act = (name: string, mbid: string) => ({
      name,
      mbid,
      headliner: false,
    });
    await upsertEvent({
      ...s,
      artists: [
        act("Listed", ""),
        act("Added", "m1"),
        act("Two Stages", "m2"),
        act("No Setlist", "m3"),
      ],
      setlists: {
        Listed: on("stage2"),
        Added: on("stage2"),
        "Two Stages": on("stage2"),
        "Two Stages · 2026-06-06": on("stage1"),
      },
    });
    await hideStage("eventim:f", "stage2");
    const e = (await ConcertEventModel.findOne({ key: "eventim:f" }).lean())!;
    expect(e.artists.map((a) => a.name)).toEqual([
      "Listed",
      "Two Stages",
      "No Setlist",
    ]);
  });

  it("hideStage keeps the bill a setlist.fm event was made from", async () => {
    const s = snap("setlistfm:v1_2026-06-05", "2026-06-05");
    for (const k of Object.keys(s.setlists))
      s.setlists[k] = { ...s.setlists[k]!, venue_id: "v1" };
    await upsertEvent(s);
    await hideStage(s.key, "v1");
    const e = (await ConcertEventModel.findOne({ key: s.key }).lean())!;
    expect(e.artists.map((a) => a.name)).toEqual(["Rammstein", "ABÉLARD"]);
  });

  it("hideStage handles act names with dots and dollars, and hides once", async () => {
    const s = snap("eventim:f", "2026-06-05", { isFestival: true });
    const rammstein = s.setlists["Rammstein"]!;
    s.setlists = {
      "Mr. Bungle": { ...rammstein, venue_id: "stage2" },
      $uicideboy$: { ...rammstein, venue_id: "stage1" },
    };
    await upsertEvent(s);
    await hideStage("eventim:f", "stage2");
    await hideStage("eventim:f", "stage2");
    const e = (await ConcertEventModel.findOne({ key: "eventim:f" }).lean())!;
    expect(e.hiddenVenues).toEqual(["stage2"]);
    expect(Object.keys(e.setlists)).toEqual(["$uicideboy$"]);
  });

  it("trackConcert returns the entry a concurrent request inserted", async () => {
    const u = new Types.ObjectId();
    const s = snap("setlistfm:x", "2026-01-29");
    const first = await trackConcert(u, s, NOW, TZ);
    const dup = Object.assign(new Error("E11000 duplicate key"), {
      code: 11000,
    });
    const spy = vi
      .spyOn(ConcertModel, "findOneAndUpdate")
      .mockRejectedValueOnce(dup);
    try {
      const again = await trackConcert(u, s, NOW, TZ);
      expect(String(again._id)).toBe(String(first._id));
    } finally {
      spy.mockRestore();
    }
  });

  it("nameFestival renames, marks a festival and keeps the first title", async () => {
    await upsertEvent(snap("setlistfm:v_2026-06-26", "2026-06-26"));
    const before = (await ConcertEventModel.findOne().lean())!.title;
    await nameFestival("setlistfm:v_2026-06-26", "Vainstream 2026");
    await nameFestival("setlistfm:v_2026-06-26", "Vainstream Rockfest 2026");
    const e = (await ConcertEventModel.findOne().lean())!;
    expect(e.title).toBe("Vainstream Rockfest 2026");
    expect(e.originalTitle).toBe(before);
    expect(e.isFestival).toBe(true);
  });

  it("unnameFestival restores the title", async () => {
    await upsertEvent(snap("setlistfm:v_2026-06-26", "2026-06-26"));
    const before = (await ConcertEventModel.findOne().lean())!.title;
    await nameFestival("setlistfm:v_2026-06-26", "Vainstream Rockfest 2026");
    await unnameFestival("setlistfm:v_2026-06-26");
    const e = (await ConcertEventModel.findOne().lean())!;
    expect(e.title).toBe(before);
    expect(e.originalTitle).toBeNull();
    expect(e.isFestival).toBe(false);
  });

  it("another user's entry is invisible", async () => {
    const u = new Types.ObjectId();
    await trackConcert(u, snap("eventim:1", "2026-12-01"), NOW, TZ);
    const d = await getDetail(new Types.ObjectId(), "eventim:1");
    expect(d?.event.key).toBe("eventim:1");
    expect(d?.entries).toEqual([]);
    expect(await getDetail(u, "eventim:missing")).toBeNull();
  });

  it("posterUrl carries the poster version", async () => {
    const u = new Types.ObjectId();
    await trackConcert(u, snap("eventim:1", "2026-12-01"), NOW, TZ);
    const posterId = new Types.ObjectId();
    await ConcertEventModel.updateOne(
      { key: "eventim:1" },
      { $set: { posterId } },
    );
    const d = (await getDetail(u, "eventim:1"))!;
    expect(d.posterUrl).toMatch(
      new RegExp(`^/tunelore/concerts/posters/${posterId}\\.webp\\?v=`),
    );
  });
});
