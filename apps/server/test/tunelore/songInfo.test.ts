import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { app } from "../../src/app";
import { AlbumModel, ArtistModel, TrackModel } from "../../src/database/Models";
import { SongInfoModel } from "../../src/tunelore/models";
import { getSongInfo, RETRY_MS } from "../../src/tunelore/songInfo";
import { cleanLastfmWiki } from "../../src/tunelore/songInfo/about";
import { getJson, SourceError } from "../../src/tunelore/songInfo/http";
import { stripTimestamps, toLyrics } from "../../src/tunelore/songInfo/lrclib";
import {
  creditsFrom,
  pickRecording,
  resetRateGate,
  searchTitle,
  wikidataIdFrom,
  type MbSearchRecording,
} from "../../src/tunelore/songInfo/musicbrainz";
import { authCookie, makeUser, useMemoryMongo } from "./helpers";

vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));

useMemoryMongo();

const noSleep = () => Promise.resolve();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const rec = (over: Partial<MbSearchRecording>): MbSearchRecording => ({
  id: "r",
  title: "Paper Lanterns",
  score: 100,
  length: 241_000,
  releases: [{ title: "Night Ferry" }],
  ...over,
});

describe("lyrics helpers", () => {
  it("strips LRC timestamps", () => {
    expect(stripTimestamps("[00:12.30] First line\n[00:15.00]Second")).toBe(
      "First line\nSecond",
    );
  });

  it("derives plain lyrics from synced ones and drops empty entries", () => {
    const base = {
      trackName: "x",
      artistName: "y",
      duration: 200,
      instrumental: false,
    };
    expect(
      toLyrics({ ...base, plainLyrics: null, syncedLyrics: "[00:01.00] Hi" }),
    ).toEqual({ plain: "Hi", synced: "[00:01.00] Hi", instrumental: false });
    expect(
      toLyrics({ ...base, plainLyrics: "  ", syncedLyrics: null }),
    ).toBeNull();
    expect(
      toLyrics({
        ...base,
        instrumental: true,
        plainLyrics: null,
        syncedLyrics: null,
      }),
    ).toEqual({ plain: "", synced: null, instrumental: true });
  });
});

describe("pickRecording", () => {
  it("prefers the recording on most releases within the length tolerance", () => {
    const picked = pickRecording("Paper Lanterns - Remastered 2011", 242_000, [
      rec({ id: "single", releases: [{ title: "a" }] }),
      rec({
        id: "canonical",
        length: 239_500,
        releases: Array(9).fill({ title: "b" }),
      }),
      rec({
        id: "too-long",
        length: 260_000,
        releases: Array(20).fill({ title: "c" }),
      }),
      rec({
        id: "video",
        video: true,
        releases: Array(30).fill({ title: "d" }),
      }),
      rec({
        id: "live",
        disambiguation: "live, 2019-05-01",
        releases: Array(30).fill({ title: "e" }),
      }),
      rec({
        id: "other",
        title: "Paper Boats",
        releases: Array(30).fill({ title: "f" }),
      }),
      rec({ id: "weak", score: 50, releases: Array(30).fill({ title: "g" }) }),
    ]);
    expect(picked?.id).toBe("canonical");
  });

  it("keeps live recordings for a live Spotify track", () => {
    const picked = pickRecording("Paper Lanterns (Live)", 241_000, [
      rec({ id: "studio" }),
      rec({ id: "live", disambiguation: "live, 2019-05-01" }),
    ]);
    expect(picked?.id).toBe("live");
  });

  it("cleans titles for the search", () => {
    expect(searchTitle("Paper Lanterns (feat. Someone) - 2011 Remaster")).toBe(
      "Paper Lanterns",
    );
  });
});

const recording = {
  id: "mb-1",
  relations: [
    { "target-type": "artist", type: "producer", artist: { name: "Ida Vale" } },
    {
      "target-type": "artist",
      type: "instrument",
      attributes: ["guitar"],
      artist: { name: "Tom Reyes" },
    },
    {
      "target-type": "artist",
      type: "instrument",
      attributes: ["piano"],
      artist: { name: "Tom Reyes" },
    },
    {
      "target-type": "artist",
      type: "vocal",
      attributes: [],
      artist: { name: "Mara Quinn" },
    },
    {
      "target-type": "artist",
      type: "engineer",
      attributes: ["assistant"],
      artist: { name: "Sam Holt" },
    },
    { "target-type": "artist", type: "mix", artist: { name: "Ida Vale" } },
    { "target-type": "artist", type: "conductor", artist: { name: "Nobody" } },
    {
      "target-type": "work",
      type: "performance",
      work: {
        id: "w1",
        title: "Paper Lanterns",
        relations: [
          {
            "target-type": "artist",
            type: "writer",
            artist: { name: "Mara Quinn" },
          },
          {
            "target-type": "artist",
            type: "writer",
            artist: { name: "Tom Reyes" },
          },
          {
            "target-type": "url",
            type: "wikidata",
            url: { resource: "https://www.wikidata.org/wiki/Q42" },
          },
        ],
      },
    },
  ],
};

describe("credits", () => {
  it("groups people by role in a fixed order and merges instruments", () => {
    expect(creditsFrom(recording)).toEqual([
      {
        role: "Written by",
        people: [{ name: "Mara Quinn" }, { name: "Tom Reyes" }],
      },
      { role: "Produced by", people: [{ name: "Ida Vale" }] },
      {
        role: "Performed by",
        people: [
          { name: "Tom Reyes", detail: "guitar, piano" },
          { name: "Mara Quinn", detail: "vocals" },
        ],
      },
      { role: "Mixed by", people: [{ name: "Ida Vale" }] },
      { role: "Engineered by", people: [{ name: "Sam Holt" }] },
    ]);
  });

  it("finds the work's Wikidata item", () => {
    expect(wikidataIdFrom(recording)).toBe("Q42");
    expect(wikidataIdFrom({ id: "x" })).toBeNull();
  });
});

describe("cleanLastfmWiki", () => {
  it("removes HTML and the Last.fm link", () => {
    expect(
      cleanLastfmWiki(
        'A song &amp; more. <a href="https://www.last.fm/x">Read more on Last.fm</a>.',
      ),
    ).toBe("A song & more.");
  });
});

describe("getJson", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("retries a busy 503, gives null for 404 and throws on other errors", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ error: "busy" }, 503))
      .mockResolvedValueOnce(json({ ok: 1 }))
      .mockResolvedValueOnce(json({}, 404))
      .mockResolvedValueOnce(json({}, 500));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getJson("X", "https://x", { sleep: noSleep })).toEqual({
      ok: 1,
    });
    expect(fetchMock.mock.calls[0]![1].headers["User-Agent"]).toMatch(
      /^Tunelore\//,
    );
    expect(await getJson("X", "https://x", { sleep: noSleep })).toBeNull();
    await expect(
      getJson("X", "https://x", { sleep: noSleep }),
    ).rejects.toBeInstanceOf(SourceError);
  });
});

/** Answers the fake sources by host; `fail` makes one host error out. */
function fakeSources(fail?: string) {
  return vi.fn(async (input: string | URL) => {
    const url = new URL(input.toString());
    if (fail && url.host.includes(fail)) return json({}, 500);
    if (url.host === "lrclib.net") {
      return json({
        trackName: "Paper Lanterns",
        artistName: "Mara Quinn",
        duration: 241,
        instrumental: false,
        plainLyrics: "Light the way",
        syncedLyrics: "[00:10.00] Light the way",
      });
    }
    if (url.host === "musicbrainz.org") {
      return url.pathname.endsWith("/recording")
        ? json({ recordings: [rec({ id: "mb-1" })] })
        : json(recording);
    }
    if (url.host === "www.wikidata.org") {
      return json({
        entities: {
          Q42: { sitelinks: { enwiki: { title: "Paper Lanterns (song)" } } },
        },
      });
    }
    if (url.host === "en.wikipedia.org") {
      return json({
        type: "standard",
        extract: '"Paper Lanterns" is a song by Mara Quinn.',
        content_urls: {
          desktop: {
            page: "https://en.wikipedia.org/wiki/Paper_Lanterns_(song)",
          },
        },
      });
    }
    return json({}, 404);
  });
}

async function storeTrack() {
  await ArtistModel.create({ id: "art1", name: "Mara Quinn" });
  await AlbumModel.create({ id: "alb1", name: "Night Ferry" });
  await TrackModel.create({
    id: "trk1",
    name: "Paper Lanterns",
    artists: ["art1"],
    album: "alb1",
    duration_ms: 241_000,
  });
}

describe("getSongInfo", () => {
  beforeEach(() => resetRateGate());
  afterEach(() => vi.unstubAllGlobals());

  it("looks the song up once and serves it from the cache after", async () => {
    await storeTrack();
    const fetchMock = fakeSources();
    vi.stubGlobal("fetch", fetchMock);
    const info = await getSongInfo("trk1", { sleep: noSleep });
    expect(info).toEqual({
      lyrics: { plain: "Light the way", synced: true, instrumental: false },
      credits: expect.arrayContaining([
        { role: "Produced by", people: [{ name: "Ida Vale" }] },
      ]),
      about: {
        text: '"Paper Lanterns" is a song by Mara Quinn.',
        source: "wikipedia",
        url: "https://en.wikipedia.org/wiki/Paper_Lanterns_(song)",
      },
      musicbrainzUrl: "https://musicbrainz.org/recording/mb-1",
    });
    const calls = fetchMock.mock.calls.length;
    expect(await getSongInfo("trk1", { sleep: noSleep })).toEqual(info);
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it("keeps what worked after a failure and retries an hour later", async () => {
    await storeTrack();
    vi.stubGlobal("fetch", fakeSources("musicbrainz"));
    const t0 = new Date("2026-12-01T12:00:00Z");
    const first = await getSongInfo("trk1", { sleep: noSleep, now: () => t0 });
    expect(first?.lyrics?.plain).toBe("Light the way");
    expect(first?.credits).toEqual([]);
    expect((await SongInfoModel.findOne({ trackId: "trk1" }))?.complete).toBe(
      false,
    );

    const fetchMock = fakeSources();
    vi.stubGlobal("fetch", fetchMock);
    const soon = new Date(t0.getTime() + RETRY_MS - 1000);
    await getSongInfo("trk1", { sleep: noSleep, now: () => soon });
    expect(fetchMock).not.toHaveBeenCalled();

    const later = new Date(t0.getTime() + RETRY_MS + 1000);
    const retried = await getSongInfo("trk1", {
      sleep: noSleep,
      now: () => later,
    });
    expect(retried?.credits.length).toBeGreaterThan(0);
    expect((await SongInfoModel.findOne({ trackId: "trk1" }))?.complete).toBe(
      true,
    );
  });

  it("shares one lookup between concurrent requests", async () => {
    await storeTrack();
    const fetchMock = fakeSources();
    vi.stubGlobal("fetch", fetchMock);
    const [a, b] = await Promise.all([
      getSongInfo("trk1", { sleep: noSleep }),
      getSongInfo("trk1", { sleep: noSleep }),
    ]);
    expect(a).toBe(b);
    expect(
      fetchMock.mock.calls.filter((c) => String(c[0]).includes("lrclib"))
        .length,
    ).toBe(1);
  });

  it("answers 404 for a track Tunelore does not store", async () => {
    vi.stubGlobal("fetch", fakeSources());
    const user = await makeUser();
    const res = await request(app)
      .get("/tunelore/track/unknown/info")
      .set("Cookie", await authCookie(user._id.toString()));
    expect(res.status).toBe(404);
  });
});
