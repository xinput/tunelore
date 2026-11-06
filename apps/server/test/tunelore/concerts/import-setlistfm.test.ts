import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  importAttended,
  runScheduledSetlistfmImports,
} from "../../../src/tunelore/concerts/importSetlistfm";
import { fromSetlistfmBill } from "../../../src/tunelore/concerts/snapshot";
import { trackConcert } from "../../../src/tunelore/concerts/store";
import { ConcertEventModel, ConcertModel } from "../../../src/tunelore/models";
import { getSettings, updateSettings } from "../../../src/tunelore/settings";
import { jsonResponse, stubFetch, useMemoryMongo } from "../helpers";
import { fixture } from "./fixtures";

useMemoryMongo();

const TZ = "Europe/Berlin";
const NOW = new Date("2026-11-01T12:00:00Z");
// 16 shows on page 1, page 2: one festival (3 stages), one more act of the
// last page-1 show, one new show.
const EXPECTED_CONCERTS = 18;
const PAGES = fixture("setlistfm_user_attended.json");

function attended() {
  return stubFetch((url) => {
    const page = url.searchParams.get("p") ?? "1";
    const body = PAGES[`page${page}`];
    return body ? jsonResponse(body) : jsonResponse({}, 404);
  });
}

beforeEach(() => {
  vi.stubEnv("SETLISTFM_API_KEY", "k");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("importAttended", () => {
  it("imports one completed concert per venue and date", async () => {
    const f = attended();
    const u = new Types.ObjectId();
    const r = await importAttended(u, "example-user", NOW, TZ);
    expect(r).toEqual({
      imported: EXPECTED_CONCERTS,
      skipped: 0,
      warnings: [],
    });
    expect(
      f.mock.calls.map((c) => new URL(c[0] as string).searchParams.get("p")),
    ).toEqual(["1", "2"]);
    const entries = await ConcertModel.find({ userId: u }).lean();
    expect(entries).toHaveLength(EXPECTED_CONCERTS);
    expect(
      entries.every((e) => e.status === "completed" && e.startDate !== null),
    ).toBe(true);
    const club = (await ConcertEventModel.findOne({
      key: "setlistfm:a880627d_2023-06-24",
    }).lean())!;
    expect(new Set(Object.keys(club.setlists))).toEqual(
      new Set(["Quiet Engines", "Ashen Choir", "Neon Orchard"]),
    );
  });

  it("groups festival stages by city and date with attended acts only", async () => {
    attended();
    await importAttended(new Types.ObjectId(), "example-user", NOW, TZ);
    const festivals = await ConcertEventModel.find({ isFestival: true }).lean();
    expect(festivals).toHaveLength(1);
    expect(Object.keys(festivals[0]!.setlists)).toHaveLength(3);
  });

  it("skips a show already tracked on the same date and city", async () => {
    attended();
    const u = new Types.ObjectId();
    const first = PAGES.page1.setlist[0];
    const other = fromSetlistfmBill([first]);
    await trackConcert(
      u,
      { ...other, key: "eventim:999", source: "eventim" },
      NOW,
      TZ,
    );
    const r = await importAttended(u, "example-user", NOW, TZ);
    expect(r.imported).toBe(EXPECTED_CONCERTS - 1);
    expect(r.skipped).toBe(1);
    expect(r.warnings[0]).toMatch(/already tracked/);
  });

  it("second run imports nothing", async () => {
    attended();
    const u = new Types.ObjectId();
    await importAttended(u, "example-user", NOW, TZ);
    const r = await importAttended(u, "example-user", NOW, TZ);
    expect(r.imported).toBe(0);
    expect(await ConcertModel.countDocuments({ userId: u })).toBe(
      EXPECTED_CONCERTS,
    );
  });

  it("warns about an unknown user", async () => {
    stubFetch(() => jsonResponse({}, 404));
    const r = await importAttended(new Types.ObjectId(), "nobody", NOW, TZ);
    expect(r).toEqual({
      imported: 0,
      skipped: 0,
      warnings: ["setlist.fm user nobody not found"],
    });
  });

  it("stores the time of the import", async () => {
    attended();
    const u = new Types.ObjectId();
    await importAttended(u, "example-user", NOW, TZ);
    expect((await getSettings(u)).concerts.setlistfmLastImportAt).toEqual(NOW);
  });
});

describe("runScheduledSetlistfmImports", () => {
  it("imports for users with the nightly import on", async () => {
    attended();
    const on = new Types.ObjectId();
    const off = new Types.ObjectId();
    await updateSettings(on, {
      concerts: { setlistfmUsername: "example-user", setlistfmAuto: true },
    });
    await updateSettings(off, {
      concerts: { setlistfmUsername: "example-user", setlistfmAuto: false },
    });
    await runScheduledSetlistfmImports(NOW);
    expect(await ConcertModel.countDocuments({ userId: on })).toBe(
      EXPECTED_CONCERTS,
    );
    expect(await ConcertModel.countDocuments({ userId: off })).toBe(0);
  });
});
