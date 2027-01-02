import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createSetlistfmClient,
  getSetlistfmClient,
  isStageName,
  parseLastUpdated,
  parseSetlist,
  SetlistfmError,
  toApiDate,
  toIsoDate,
  type SfmSetlist,
} from "../../../src/tunelore/concerts/setlistfm";
import { jsonResponse, stubFetch } from "../helpers";
import { fixture } from "./fixtures";

const RAMMSTEIN_MBID = "b2d122f9-eadb-4930-a196-8f221eeb0c66";

function client() {
  return createSetlistfmClient({ apiKey: "k", minGapMs: 0, retryAfterMs: 0 });
}

beforeEach(() => {
  vi.unstubAllEnvs();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("setlist.fm client", () => {
  it("sends the api key header and parses setlists", async () => {
    const f = stubFetch(() =>
      jsonResponse(fixture("setlistfm_setlists_rammstein.json")),
    );
    const r = await client().searchSetlists({ artistMbid: RAMMSTEIN_MBID });
    const init = f.mock.calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("k");
    const url = new URL(f.mock.calls[0]![0] as string);
    expect(url.pathname).toBe("/rest/1.0/search/setlists");
    expect(url.searchParams.get("artistMbid")).toBe(RAMMSTEIN_MBID);
    expect(r.setlists.length).toBe(20);
    expect(r.total).toBe(917);
  });

  it("passes city, date, venue, year and page", async () => {
    const f = stubFetch(() => jsonResponse({ setlist: [], total: 0 }));
    await client().searchSetlists({
      cityName: "Gelsenkirchen",
      date: "2024-06-04",
      venueId: "33d6b4c5",
      year: 2024,
      p: 2,
    });
    const url = new URL(f.mock.calls[0]![0] as string);
    expect(url.searchParams.get("cityName")).toBe("Gelsenkirchen");
    expect(url.searchParams.get("date")).toBe("04-06-2024");
    expect(url.searchParams.get("venueId")).toBe("33d6b4c5");
    expect(url.searchParams.get("year")).toBe("2024");
    expect(url.searchParams.get("p")).toBe("2");
  });

  it("treats 404 as an empty result", async () => {
    stubFetch(() => jsonResponse({ code: 404 }, 404));
    expect(await client().searchSetlists({ cityName: "Nowhere" })).toEqual({
      setlists: [],
      total: 0,
      page: 1,
      perPage: 20,
    });
  });

  it("throws SetlistfmError with status on 429", async () => {
    stubFetch(() => new Response("slow down", { status: 429 }));
    await expect(
      client().searchSetlists({ cityName: "X" }),
    ).rejects.toMatchObject({ name: "SetlistfmError", status: 429 });
    await expect(
      client().searchSetlists({ cityName: "X" }),
    ).rejects.toBeInstanceOf(SetlistfmError);
  });

  it("retries once after a 429", async () => {
    let calls = 0;
    stubFetch(() =>
      ++calls === 1
        ? new Response("slow down", { status: 429 })
        : jsonResponse({ setlist: [], total: 3 }),
    );
    const r = await client().searchSetlists({ cityName: "X" });
    expect(r.total).toBe(3);
    expect(calls).toBe(2);
  });

  it("spaces requests to stay under the rate limit", async () => {
    const at: number[] = [];
    stubFetch(() => {
      at.push(Date.now());
      return jsonResponse({ setlist: [], total: 0 });
    });
    const c = createSetlistfmClient({ apiKey: "k", minGapMs: 80 });
    await Promise.all([
      c.searchSetlists({ p: 1 }),
      c.searchSetlists({ p: 2 }),
      c.searchSetlists({ p: 3 }),
    ]);
    expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(75);
    expect(at[2]! - at[1]!).toBeGreaterThanOrEqual(75);
  });

  it("resolves the artist by exact name, not the first fuzzy hit", async () => {
    stubFetch(() => jsonResponse(fixture("setlistfm_artists_rammstein.json")));
    const a = await client().resolveArtist("rammstein");
    expect(a).toEqual({ mbid: RAMMSTEIN_MBID, name: "Rammstein" });
  });

  it("caches resolved artists", async () => {
    const f = stubFetch(() =>
      jsonResponse(fixture("setlistfm_artists_rammstein.json")),
    );
    const c = client();
    await c.resolveArtist("Rammstein");
    await c.resolveArtist("RAMMSTEIN");
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("finds the act's show in the city, or its only show in a town spelled differently", async () => {
    const day = fixture("setlistfm_event_gelsenkirchen.json");
    stubFetch((url) =>
      url.pathname.endsWith("/search/artists")
        ? jsonResponse(fixture("setlistfm_artists_rammstein.json"))
        : jsonResponse({ ...day, setlist: day.setlist.slice(0, 1) }),
    );
    const c = client();
    for (const spelling of ["Gelsenkirchen-Buer", "Gelsenkirchn", ""]) {
      expect(
        await c.findEvent("Rammstein", "2024-06-04", spelling),
      ).toHaveLength(1);
    }
    expect(
      await c.findEvent("Rammstein", "2024-06-04", "Gelsenkirchen"),
    ).toHaveLength(1);
    expect(
      await c.findEvent("Rammstein", "2024-06-04", "Somewhere Else"),
    ).toEqual([]);
  });

  it("takes no show of an act that only sounds like the searched one", async () => {
    const f = stubFetch((url) =>
      url.pathname.endsWith("/search/artists")
        ? jsonResponse(fixture("setlistfm_artists_rammstein.json"))
        : jsonResponse(fixture("setlistfm_event_gelsenkirchen.json")),
    );
    expect(
      await client().findEvent("Rammstain", "2024-06-04", "Gelsenkirchen"),
    ).toEqual([]);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("reads every page of a festival day", async () => {
    const f = stubFetch((url) =>
      jsonResponse(
        fixture(
          url.searchParams.get("p") === "2"
            ? "setlistfm_festival_day_p2.json"
            : "setlistfm_festival_day_p1.json",
        ),
      ),
    );
    const raws = await client().festivalDay("Nürburg", "2024-06-07");
    expect(f).toHaveBeenCalledTimes(2);
    expect(raws).toHaveLength(23);
  });

  it("encodes the username of the attended list", async () => {
    const f = stubFetch(() =>
      jsonResponse(fixture("setlistfm_user_attended.json").page1),
    );
    await client().userAttended("a b/c", 1);
    expect(new URL(f.mock.calls[0]![0] as string).pathname).toBe(
      "/rest/1.0/user/a%20b%2Fc/attended",
    );
  });

  it("getSetlistfmClient returns null without a key", () => {
    vi.stubEnv("SETLISTFM_API_KEY", "");
    vi.stubEnv("SETLISTFM_API_KEY_FILE", "");
    expect(getSetlistfmClient()).toBeNull();
  });
});

describe("setlist.fm helpers", () => {
  it("converts dates both ways", () => {
    expect(toIsoDate("04-06-2024")).toBe("2024-06-04");
    expect(toApiDate("2024-06-04")).toBe("04-06-2024");
  });

  it("parses a setlist into the stored shape", () => {
    const raw: SfmSetlist = fixture("setlistfm_event_gelsenkirchen.json")
      .setlist[0]!;
    const p = parseSetlist(raw);
    expect(p.setlist_id).toBe(raw.id);
    expect(p.date).toBe(toIsoDate(raw.eventDate));
    expect(p.venue_id).toBe(raw.venue.id);
    expect(p.last_updated).toBe(raw.lastUpdated);
    expect(p.sets.length).toBeGreaterThan(0);
    expect(p.sets[0]!.songs[0]).toEqual(
      expect.objectContaining({
        name: expect.any(String),
        tape: expect.any(Boolean),
      }),
    );
  });

  it("detects stage venues", () => {
    expect(isStageName("Utopia Stage")).toBe(true);
    expect(isStageName("Zeltbühne")).toBe(false);
    expect(isStageName("Zelt")).toBe(true);
    expect(isStageName("Turbinenhalle")).toBe(false);
  });

  it("parses lastUpdated and rejects junk", () => {
    expect(
      parseLastUpdated("2024-08-01T10:00:00.000+0000")?.toISOString(),
    ).toBe("2024-08-01T10:00:00.000Z");
    expect(parseLastUpdated("")).toBeNull();
  });
});
