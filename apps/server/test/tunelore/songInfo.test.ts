import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { app } from "../../src/app";
import { AlbumModel, ArtistModel, TrackModel } from "../../src/database/Models";
import { SongInfoModel } from "../../src/tunelore/models";
import {
  getSongInfo,
  getSongLyrics,
  RETRY_MS,
} from "../../src/tunelore/songInfo";
import {
  aboutFromLastfm,
  cleanLastfmWiki,
} from "../../src/tunelore/songInfo/about";
import { getJson, SourceError } from "../../src/tunelore/songInfo/http";
import {
  findLyrics,
  stripTimestamps,
  toLyrics,
} from "../../src/tunelore/songInfo/lrclib";
import {
  creditsFrom,
  findSong,
  pickRecording,
  resetRateGate,
  wikidataIdFrom,
  type MbSearchRecording,
} from "../../src/tunelore/songInfo/musicbrainz";
import { creditsArtist, searchTitle } from "../../src/tunelore/songInfo/titles";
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

  it("does not take a variant word in the song's own name for a version", () => {
    const picked = pickRecording("Live Forever", 241_000, [
      rec({ id: "studio", title: "Live Forever" }),
      rec({
        id: "live",
        title: "Live Forever",
        disambiguation: "live, 1996",
        releases: Array(9).fill({ title: "a" }),
      }),
    ]);
    expect(picked?.id).toBe("studio");
  });

  it("reads the version from the MusicBrainz title too", () => {
    const remix = rec({ id: "remix", title: "Paper Lanterns (Kito remix)" });
    expect(
      pickRecording("Paper Lanterns - Kito Remix", 241_000, [rec({}), remix])
        ?.id,
    ).toBe("remix");
    expect(pickRecording("Paper Lanterns", 241_000, [remix])).toBeUndefined();
  });

  it("cleans titles for the search", () => {
    expect(searchTitle("Paper Lanterns (feat. Someone) - 2011 Remaster")).toBe(
      "Paper Lanterns",
    );
  });
});

describe("findLyrics search", () => {
  afterEach(() => vi.unstubAllGlobals());

  const entry = (
    trackName: string,
    artistName: string,
    plainLyrics: string,
  ) => ({
    trackName,
    artistName,
    duration: 241,
    instrumental: false,
    plainLyrics,
    syncedLyrics: null,
  });
  /** No exact match; the search answers with these entries. */
  function searchGives(entries: unknown[]) {
    const fetchMock = vi.fn(async (input: string | URL) =>
      new URL(input.toString()).pathname.endsWith("/get")
        ? json({}, 404)
        : json(entries),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }
  const query = (title: string) => ({
    title,
    artist: "Mara Quinn",
    album: "Night Ferry",
    durationMs: 241_000,
  });

  it("skips other songs, artists and versions of the same length", async () => {
    searchGives([
      entry("Coming Home", "Mara Quinn", "other song"),
      entry("Home", "Mara Quinnell", "other artist"),
      entry("Home (Live)", "Mara Quinn", "other version"),
      entry("Home", "Mara Quinn & Tom Reyes", "right"),
    ]);
    const found = await findLyrics(query("Home"), { sleep: noSleep });
    expect(found?.plain).toBe("right");
  });

  it("searches without the remaster suffix but keeps the version", async () => {
    const fetchMock = searchGives([entry("Home", "Mara Quinn", "right")]);
    const searched = () =>
      new URL(String(fetchMock.mock.calls.at(-1)![0])).searchParams.get(
        "track_name",
      );
    const found = await findLyrics(query("Home - Remastered 2009"), {
      sleep: noSleep,
    });
    expect(searched()).toBe("Home");
    expect(found?.plain).toBe("right");
    expect(
      await findLyrics(query("Home - Live at Dock 4"), { sleep: noSleep }),
    ).toBeNull();
    expect(searched()).toBe("Home live");
  });

  it("finds an artist in a joint credit", () => {
    expect(creditsArtist("Earth, Wind & Fire", "Earth, Wind & Fire")).toBe(
      true,
    );
    expect(creditsArtist("Ida Vale feat. Mara Quinn", "Mara Quinn")).toBe(true);
    expect(creditsArtist("!!!", "!!!")).toBe(true);
    expect(creditsArtist("???", "!!!")).toBe(false);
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

describe("aboutFromLastfm", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gives null for an unknown track and throws on other errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(json({ error: 6, message: "Track not found" }))
        .mockResolvedValueOnce(json({ error: 29, message: "Rate limit" })),
    );
    expect(await aboutFromLastfm("k", "a", "t")).toBeNull();
    await expect(aboutFromLastfm("k", "a", "t")).rejects.toThrow(/error 29/);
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

  it("waits as long as Retry-After asks, and gives up on a long one", async () => {
    const busy = (seconds: string) =>
      new Response("{}", { status: 503, headers: { "Retry-After": seconds } });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(busy("7"))
      .mockResolvedValueOnce(json({ ok: 1 }))
      .mockResolvedValueOnce(busy("600"));
    vi.stubGlobal("fetch", fetchMock);
    const sleep = vi.fn(noSleep);
    await getJson("X", "https://x", { sleep });
    expect(sleep.mock.calls).toEqual([[7000]]);
    await expect(getJson("X", "https://x", { sleep })).rejects.toThrow(/503/);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("keeps MusicBrainz retries a second apart from other requests", async () => {
    resetRateGate();
    let clock = 1_000_000;
    const sent: number[] = [];
    let busy = 3;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        sent.push(clock);
        return busy-- > 0 ? json({}, 503) : json({ recordings: [] });
      }),
    );
    // Sleepers wake in time order on a fake clock
    const waiting: { at: number; wake: () => void }[] = [];
    const sleep = (ms: number) =>
      new Promise<void>((wake) => waiting.push({ at: clock + ms, wake }));
    let done = false;
    const q = { title: "a", artist: "b", album: "c", durationMs: 1 };
    const opts = { sleep, now: () => clock };
    const both = Promise.all([findSong(q, opts), findSong(q, opts)]).then(
      () => (done = true),
    );
    while (!done) {
      await new Promise((resolve) => setImmediate(resolve));
      const next = waiting.sort((a, b) => a.at - b.at).shift();
      if (!next) continue;
      clock = Math.max(clock, next.at);
      next.wake();
    }
    await both;
    expect(sent).toHaveLength(7);
    for (let i = 1; i < sent.length; i += 1) {
      expect(sent[i]! - sent[i - 1]!).toBeGreaterThanOrEqual(1000);
    }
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
    expect(first?.credits).toEqual([]);
    expect(
      (await SongInfoModel.findOne({ trackId: "trk1" }))?.detailsCheck?.ok,
    ).toBe(false);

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
    expect(
      (await SongInfoModel.findOne({ trackId: "trk1" }))?.detailsCheck?.ok,
    ).toBe(true);
  });

  it("shares one lookup between concurrent requests", async () => {
    await storeTrack();
    const fetchMock = fakeSources();
    vi.stubGlobal("fetch", fetchMock);
    const [a, b] = await Promise.all([
      getSongLyrics("trk1", { sleep: noSleep }),
      getSongLyrics("trk1", { sleep: noSleep }),
    ]);
    expect(a).toBe(b);
    expect(
      fetchMock.mock.calls.filter((c) => String(c[0]).includes("lrclib"))
        .length,
    ).toBe(1);
  });

  it("serves lyrics without asking MusicBrainz, and caches both parts", async () => {
    await storeTrack();
    const fetchMock = fakeSources();
    vi.stubGlobal("fetch", fetchMock);
    const lyrics = await getSongLyrics("trk1", { sleep: noSleep });
    expect(lyrics).toEqual({
      lyrics: { plain: "Light the way", synced: true, instrumental: false },
      failed: false,
    });
    expect(
      fetchMock.mock.calls.every((c) => String(c[0]).includes("lrclib")),
    ).toBe(true);

    await getSongInfo("trk1", { sleep: noSleep });
    const calls = fetchMock.mock.calls.length;
    expect(await getSongLyrics("trk1", { sleep: noSleep })).toEqual(lyrics);
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it("says so when the lyrics lookup failed, also from the cache", async () => {
    await storeTrack();
    vi.stubGlobal("fetch", fakeSources("lrclib"));
    const failed = { lyrics: null, failed: true };
    expect(await getSongLyrics("trk1", { sleep: noSleep })).toEqual(failed);
    expect(await getSongLyrics("trk1", { sleep: noSleep })).toEqual(failed);
  });

  it("looks up again what was cached before the stricter matching", async () => {
    await storeTrack();
    await SongInfoModel.collection.insertOne({
      trackId: "trk1",
      lyrics: { plain: "Wrong song", synced: null, instrumental: false },
      credits: [{ role: "Mixed by", people: [{ name: "Wrong" }] }],
      about: null,
      mbid: "wrong",
      complete: true,
      fetchedAt: new Date(),
    });
    // Not even as a fallback while the sources are down
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({}, 500)),
    );
    expect(
      (await getSongLyrics("trk1", { sleep: noSleep }))?.lyrics,
    ).toBeNull();
    expect((await getSongInfo("trk1", { sleep: noSleep }))?.credits).toEqual(
      [],
    );
  });

  it("answers 404 for a track Tunelore does not store", async () => {
    vi.stubGlobal("fetch", fakeSources());
    const user = await makeUser();
    for (const part of ["info", "lyrics"]) {
      const res = await request(app)
        .get(`/tunelore/track/unknown/${part}`)
        .set("Cookie", await authCookie(user._id.toString()));
      expect(res.status).toBe(404);
    }
  });
});
