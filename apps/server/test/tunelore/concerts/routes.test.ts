import sharp from "sharp";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { app } from "../../../src/app";
import { ArtistModel, TrackModel } from "../../../src/database/Models";
import {
  ConcertEventModel,
  ConcertModel,
  ConcertPosterModel,
  EventModel,
} from "../../../src/tunelore/models";
import {
  authCookie,
  eventFixture,
  jsonResponse,
  knownTrack,
  makeUser,
  playTrack,
  stubFetch,
  useMemoryMongo,
} from "../helpers";
import { eventDoc, fixture } from "./fixtures";

vi.mock("../../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));

useMemoryMongo();

async function login() {
  const user = await makeUser();
  return { user, cookie: await authCookie(user._id.toString()) };
}

async function discovered(pid = "77") {
  await EventModel.create(
    eventFixture(`ev_${pid}_korn`, {
      provider: "eventim",
      eventName: "KoRn",
      datetime: "2027-06-01T20:00:00",
    }),
  );
}

async function png(width: number, height: number) {
  return sharp({ create: { width, height, channels: 3, background: "#fff" } })
    .png()
    .toBuffer();
}

beforeEach(() => {
  vi.stubEnv("SETLISTFM_API_KEY", "k");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("concert routes", () => {
  it("routes require login", async () => {
    expect((await request(app).get("/tunelore/concerts")).status).toBe(401);
    expect((await request(app).get("/tunelore/concerts/stats")).status).toBe(
      401,
    );
  });

  it("POST /track twice returns the same entry", async () => {
    const { cookie } = await login();
    await discovered();
    const a = await request(app)
      .post("/tunelore/concerts/track")
      .set("Cookie", cookie)
      .send({ key: "eventim:77" });
    const b = await request(app)
      .post("/tunelore/concerts/track")
      .set("Cookie", cookie)
      .send({ key: "eventim:77" });
    expect(a.status).toBe(200);
    expect(b.body._id).toBe(a.body._id);
    expect(a.body.status).toBe("planning");
  });

  it("POST /track accepts a discovered event id", async () => {
    const { cookie } = await login();
    await discovered();
    const r = await request(app)
      .post("/tunelore/concerts/track")
      .set("Cookie", cookie)
      .send({ eventId: "ev_77_korn" });
    expect(r.status).toBe(200);
    expect(r.body.eventKey).toBe("eventim:77");
  });

  it("POST /track returns 404 for an unknown event", async () => {
    const { cookie } = await login();
    stubFetch(() => jsonResponse({}, 404));
    const r = await request(app)
      .post("/tunelore/concerts/track")
      .set("Cookie", cookie)
      .send({ key: "eventim:404" });
    expect(r.status).toBe(404);
  });

  it("lists, patches and deletes the user's own entries", async () => {
    const { cookie } = await login();
    await discovered();
    const t = await request(app)
      .post("/tunelore/concerts/track")
      .set("Cookie", cookie)
      .send({ key: "eventim:77" });
    const list = await request(app)
      .get("/tunelore/concerts")
      .set("Cookie", cookie);
    expect(list.body.upcoming).toHaveLength(1);
    const patched = await request(app)
      .patch(`/tunelore/concerts/entries/${t.body._id}`)
      .set("Cookie", cookie)
      .send({ status: "completed", score: 7, notes: "x" });
    expect(patched.body).toMatchObject({
      status: "completed",
      score: 7,
      notes: "x",
    });
    // "dropped" is retired: "Didn't go" deletes the entry.
    expect(
      (
        await request(app)
          .patch(`/tunelore/concerts/entries/${t.body._id}`)
          .set("Cookie", cookie)
          .send({ status: "dropped" })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .patch(`/tunelore/concerts/entries/${t.body._id}`)
          .set("Cookie", cookie)
          .send({ score: 11 })
      ).status,
    ).toBe(400);
    const other = await login();
    expect(
      (
        await request(app)
          .delete(`/tunelore/concerts/entries/${t.body._id}`)
          .set("Cookie", other.cookie)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .delete(`/tunelore/concerts/entries/${t.body._id}`)
          .set("Cookie", cookie)
      ).status,
    ).toBe(204);
  });

  it("GET /events/:key returns the detail with its lineup or 404", async () => {
    const { cookie } = await login();
    await ConcertEventModel.create(eventDoc("eventim:1"));
    const ok = await request(app)
      .get("/tunelore/concerts/events/eventim:1")
      .set("Cookie", cookie);
    expect(ok.body.event.key).toBe("eventim:1");
    expect(ok.body.entries).toEqual([]);
    expect(ok.body.lineup).toEqual(
      ok.body.event.artists.map((a: { name: string }) => ({
        name: a.name,
        artistId: null,
        images: [],
      })),
    );
    expect(
      (
        await request(app)
          .get("/tunelore/concerts/events/eventim:2")
          .set("Cookie", cookie)
      ).status,
    ).toBe(404);
  });

  it("GET /events/:key/fan returns the listening story or 404", async () => {
    const { user, cookie } = await login();
    await ConcertEventModel.create(
      eventDoc("eventim:1", {
        artists: [{ name: "Paleface Swiss", mbid: "", headliner: true }],
      }),
    );
    await knownTrack("t1", "Hatred", "a1", "Paleface Swiss");
    await playTrack(
      user._id,
      "t1",
      "a1",
      [1, 2, 3, 4, 5].map((d) => new Date(Date.UTC(2024, 0, d))),
    );
    const ok = await request(app)
      .get("/tunelore/concerts/events/eventim:1/fan")
      .set("Cookie", cookie);
    expect(ok.body.fan).toMatchObject({ artist: "Paleface Swiss", plays: 5 });
    expect(
      (
        await request(app)
          .get("/tunelore/concerts/events/eventim:2/fan")
          .set("Cookie", cookie)
      ).status,
    ).toBe(404);
  });

  it("GET /events/:key/forecast is null without a favourite act, 404 unknown", async () => {
    const { cookie } = await login();
    await ConcertEventModel.create(eventDoc("eventim:1"));
    const ok = await request(app)
      .get("/tunelore/concerts/events/eventim:1/forecast")
      .set("Cookie", cookie);
    expect(ok.body).toEqual({ forecast: null });
    expect(
      (
        await request(app)
          .get("/tunelore/concerts/events/eventim:2/forecast")
          .set("Cookie", cookie)
      ).status,
    ).toBe(404);
  });

  it("refresh needs a tracked event and returns 429 within 5 minutes", async () => {
    const { user, cookie } = await login();
    await ConcertEventModel.create(
      eventDoc("eventim:1", { setlistsCheckedAt: new Date() }),
    );
    const refresh = () =>
      request(app)
        .post("/tunelore/concerts/events/eventim:1/refresh")
        .set("Cookie", cookie);
    expect((await refresh()).status).toBe(404);
    await ConcertModel.create({
      userId: user._id,
      eventKey: "eventim:1",
      status: "planning",
    });
    expect((await refresh()).status).toBe(429);
  });

  it("hide-stage needs a tracked event", async () => {
    const { user, cookie } = await login();
    await ConcertEventModel.create(eventDoc("eventim:1"));
    const url = "/tunelore/concerts/events/eventim:1/hide-stage";
    expect(
      (
        await request(app)
          .post(url)
          .set("Cookie", cookie)
          .send({ venueId: "v" })
      ).status,
    ).toBe(404);
    await ConcertModel.create({
      userId: user._id,
      eventKey: "eventim:1",
      status: "planning",
    });
    expect(
      (
        await request(app)
          .post(url)
          .set("Cookie", cookie)
          .send({ venueId: "v" })
      ).status,
    ).toBe(204);
  });

  it("festival name can be set by a user who tracks the event, and undone", async () => {
    stubFetch(() => jsonResponse({}, 404));
    const { user, cookie } = await login();
    await ConcertEventModel.create(eventDoc("setlistfm:v_2026-06-26"));
    const url = "/tunelore/concerts/events/setlistfm:v_2026-06-26/festival";
    const name = { name: "  Vainstream Rockfest 2026 " };
    expect(
      (await request(app).put(url).set("Cookie", cookie).send(name)).status,
    ).toBe(404);
    await ConcertModel.create({
      userId: user._id,
      eventKey: "setlistfm:v_2026-06-26",
      status: "completed",
    });
    expect(
      (await request(app).put(url).set("Cookie", cookie).send({ name: " " }))
        .status,
    ).toBe(400);
    const put = await request(app).put(url).set("Cookie", cookie).send(name);
    expect(put.status).toBe(200);
    expect(put.body.title).toBe("Vainstream Rockfest 2026");
    expect(put.body.isFestival).toBe(true);
    const del = await request(app).delete(url).set("Cookie", cookie);
    expect(del.status).toBe(200);
    expect(del.body.title).toBe("Paleface Swiss - Cursed Tour 2026");
    expect(del.body.originalTitle).toBeNull();
  });

  it("poster upload stores a webp and serves it", async () => {
    const { user, cookie } = await login();
    await ConcertEventModel.create(eventDoc("eventim:1"));
    await ConcertModel.create({
      userId: user._id,
      eventKey: "eventim:1",
      status: "planning",
    });
    const up = await request(app)
      .post("/tunelore/concerts/events/eventim:1/poster")
      .set("Cookie", cookie)
      .attach("file", await png(300, 400), "p.png");
    expect(up.status).toBe(200);
    const img = await request(app).get(up.body.posterUrl);
    expect(img.status).toBe(200);
    expect(img.headers["content-type"]).toBe("image/webp");
    expect(img.headers["cache-control"]).toContain("immutable");
  });

  it("poster upload over 10 MB is rejected with 413", async () => {
    const { user, cookie } = await login();
    await ConcertEventModel.create(eventDoc("eventim:1"));
    await ConcertModel.create({
      userId: user._id,
      eventKey: "eventim:1",
      status: "planning",
    });
    const r = await request(app)
      .post("/tunelore/concerts/events/eventim:1/poster")
      .set("Cookie", cookie)
      .attach("file", Buffer.alloc(10 * 1024 * 1024 + 1), "big.png");
    expect(r.status).toBe(413);
    expect(await ConcertPosterModel.countDocuments()).toBe(0);
  });

  it("poster pick rejects a foreign url", async () => {
    const { user, cookie } = await login();
    await ConcertEventModel.create(eventDoc("eventim:1"));
    await ConcertModel.create({
      userId: user._id,
      eventKey: "eventim:1",
      status: "planning",
    });
    const r = await request(app)
      .post("/tunelore/concerts/events/eventim:1/poster")
      .set("Cookie", cookie)
      .send({ imageUrl: "https://evil.example/x.jpg" });
    expect(r.status).toBe(400);
  });

  it("poster candidates are 503 without degoog", async () => {
    const { user, cookie } = await login();
    await ConcertEventModel.create(eventDoc("eventim:1"));
    await ConcertModel.create({
      userId: user._id,
      eventKey: "eventim:1",
      status: "planning",
    });
    const r = await request(app)
      .get("/tunelore/concerts/events/eventim:1/posters")
      .set("Cookie", cookie);
    expect(r.status).toBe(503);
  });

  it("unknown poster is 404", async () => {
    expect(
      (
        await request(app).get(
          "/tunelore/concerts/posters/000000000000000000000000.webp",
        )
      ).status,
    ).toBe(404);
  });

  it("setlist.fm import is 503 without a key and imports with one", async () => {
    const { cookie } = await login();
    vi.stubEnv("SETLISTFM_API_KEY", "");
    const off = await request(app)
      .post("/tunelore/concerts/import/setlistfm")
      .set("Cookie", cookie)
      .send({ username: "example-user" });
    expect(off.status).toBe(503);
    vi.stubEnv("SETLISTFM_API_KEY", "k");
    const pages = fixture("setlistfm_user_attended.json");
    stubFetch((url) => {
      if (url.hostname !== "api.setlist.fm") return jsonResponse({}, 404);
      const body = pages[`page${url.searchParams.get("p") ?? "1"}`];
      return body ? jsonResponse(body) : jsonResponse({}, 404);
    });
    const on = await request(app)
      .post("/tunelore/concerts/import/setlistfm")
      .set("Cookie", cookie)
      .send({ username: "example-user" });
    expect(on.status).toBe(200);
    expect(on.body.imported).toBe(18);
  });

  it("GET /status reports the configured features", async () => {
    const { cookie } = await login();
    vi.stubEnv("DEGOOG_URL", "");
    const r = await request(app)
      .get("/tunelore/concerts/status")
      .set("Cookie", cookie);
    expect(r.body).toEqual({ setlistfm: true, degoog: false });
  });

  it("GET /search validates the query", async () => {
    const { cookie } = await login();
    expect(
      (
        await request(app)
          .get("/tunelore/concerts/search")
          .set("Cookie", cookie)
      ).status,
    ).toBe(400);
  });

  it("GET /live/artist/:id and /live/track/:id list the concerts seen live", async () => {
    const { user, cookie } = await login();
    await ArtistModel.create({ id: "art1", name: "Architects" });
    await TrackModel.create({
      id: "trk1",
      name: "Doomsday",
      artists: ["art1"],
    });
    await ConcertEventModel.create(
      eventDoc("setlistfm:a", {
        date: "2024-05-01",
        setlists: {
          Architects: {
            setlist_id: "s",
            url: "",
            tour: "",
            date: "2024-05-01",
            venue_id: "v",
            venue_name: "",
            last_updated: "",
            sets: [
              {
                name: "",
                encore: 0,
                songs: [
                  {
                    name: "Doomsday",
                    cover: null,
                    with: null,
                    tape: false,
                    info: "",
                  },
                ],
              },
            ],
          },
        },
      }),
    );
    await ConcertModel.create({
      userId: user._id,
      eventKey: "setlistfm:a",
      status: "completed",
      startDate: new Date("2024-05-01T19:00:00Z"),
    });

    const artist = await request(app)
      .get("/tunelore/concerts/live/artist/art1")
      .set("Cookie", cookie);
    expect(artist.body).toMatchObject({ count: 1, songsHeard: 1 });
    const track = await request(app)
      .get("/tunelore/concerts/live/track/trk1")
      .set("Cookie", cookie);
    expect(track.body.concerts[0]).toMatchObject({
      key: "setlistfm:a",
      slot: "Opener",
    });
    expect(
      (
        await request(app)
          .get("/tunelore/concerts/live/artist/missing")
          .set("Cookie", cookie)
      ).body,
    ).toEqual({ count: 0, songsHeard: 0, concerts: [] });
  });

  it("GET /stats links artists and songs to the library", async () => {
    const { user, cookie } = await login();
    await ArtistModel.create({ id: "art1", name: "Architects" });
    await ConcertEventModel.create(
      eventDoc("eventim:x", {
        artists: [{ name: "Architects", mbid: "", headliner: true }],
      }),
    );
    await ConcertModel.create({
      userId: user._id,
      eventKey: "eventim:x",
      status: "completed",
      startDate: new Date("2024-05-01T19:00:00Z"),
    });
    const r = await request(app)
      .get("/tunelore/concerts/stats")
      .set("Cookie", cookie);
    expect(r.body.topArtists).toEqual([
      { name: "Architects", count: 1, artistId: "art1" },
    ]);
  });
});

describe("manual concerts", () => {
  const CA =
    "https://www.concertarchives.org/concerts/underground-festival-2010";
  const KEY = "manual:ca-underground-festival-2010";
  const body = {
    title: "Asking Alexandria / Dance Gavin Dance / Face / In Fear",
    date: "2010-04-14",
    venueName: "Underground",
    city: "Cologne",
    isFestival: false,
    artists: [
      { name: "Asking Alexandria", headliner: true },
      { name: "Dance Gavin Dance", headliner: false },
      { name: "Face", headliner: false },
      { name: "In Fear", headliner: false },
    ],
    sourceUrl: CA,
    probableSetlists: [
      {
        act: "Asking Alexandria",
        date: "2010-04-27",
        url: "https://www.setlist.fm/setlist/asking-alexandria/2010/wedgewood-rooms-portsmouth-england-53d17ba9.html",
        songs: ["A Prophecy", "When Everyday's the Weekend"],
      },
      {
        act: "Dance Gavin Dance",
        date: "2010-04-16",
        url: "https://www.setlist.fm/setlist/dance-gavin-dance/2010/live-forum-milan-italy-33d4fc1d.html",
        songs: ["Carl Barker"],
      },
    ],
  };

  beforeEach(() => {
    // setlist.fm knows nothing about the show
    stubFetch(() => new Response("{}", { status: 404 }));
  });

  function post(cookie: string, b: object) {
    return request(app)
      .post("/tunelore/concerts/manual")
      .set("Cookie", cookie)
      .send(b);
  }

  it("POST /manual tracks the concert with probable setlists", async () => {
    const { cookie } = await login();
    const res = await post(cookie, body);
    expect(res.status).toBe(200);
    expect(res.body.eventKey).toBe(KEY);
    expect(res.body.status).toBe("completed");
    const e = await ConcertEventModel.findOne({ key: KEY }).lean();
    expect(e!.source).toBe("manual");
    expect(e!.sourceUrl).toBe(CA);
    expect(e!.setlists["Asking Alexandria"]!.probable).toBe(true);
    expect(e!.setlists["Dance Gavin Dance"]!.sets[0]!.songs).toHaveLength(1);
    const detail = await request(app)
      .get(`/tunelore/concerts/events/${KEY}`)
      .set("Cookie", cookie);
    expect(detail.status).toBe(200);
  });

  it("a second user reuses the event and keeps its details", async () => {
    const a = await login();
    const b = await login();
    await post(a.cookie, body);
    const res = await post(b.cookie, { ...body, title: "Other" });
    expect(res.status).toBe(200);
    expect(await ConcertEventModel.countDocuments()).toBe(1);
    expect(await ConcertModel.countDocuments({ eventKey: KEY })).toBe(2);
    const e = await ConcertEventModel.findOne({ key: KEY }).lean();
    expect(e!.title).toBe(body.title);
  });

  it("POST /manual rejects bad input", async () => {
    const { cookie } = await login();
    expect(
      (await post(cookie, { ...body, endDate: "2010-04-13" })).status,
    ).toBe(400);
    expect(
      (
        await post(cookie, {
          ...body,
          probableSetlists: [{ ...body.probableSetlists[0], act: "Nobody" }],
        })
      ).status,
    ).toBe(400);
    expect(
      (await post(cookie, { ...body, sourceUrl: "https://evil.example/x" }))
        .status,
    ).toBe(400);
    expect((await post(cookie, { ...body, artists: [] })).status).toBe(400);
    for (const dates of [
      { date: "2025-13-01" },
      { date: "2025-02-30" },
      { date: "2025-01-01", endDate: "9999-12-31" },
      { date: "2025-06-01", endDate: "2025-06-15" },
    ]) {
      expect((await post(cookie, { ...body, ...dates })).status).toBe(400);
    }
    expect(
      (
        await post(cookie, {
          ...body,
          date: "2025-06-01",
          endDate: "2025-06-14",
        })
      ).status,
    ).toBe(200);
  });

  it("PUT /events/:key/manual edits tracked manual events only", async () => {
    const { user, cookie } = await login();
    const other = await login();
    await post(cookie, body);
    const edit = { ...body, title: "Underground 2010" };
    delete (edit as Partial<typeof body>).sourceUrl;
    delete (edit as Partial<typeof body>).probableSetlists;
    const put = (c: string, key: string) =>
      request(app)
        .put(`/tunelore/concerts/events/${key}/manual`)
        .set("Cookie", c)
        .send(edit);
    const ok = await put(cookie, KEY);
    expect(ok.status).toBe(200);
    expect(ok.body.title).toBe("Underground 2010");
    expect((await put(other.cookie, KEY)).status).toBe(404);
    await ConcertEventModel.create(eventDoc("setlistfm:v_2010-04-14"));
    await ConcertModel.create({
      userId: user._id,
      eventKey: "setlistfm:v_2010-04-14",
      status: "completed",
    });
    expect((await put(cookie, "setlistfm:v_2010-04-14")).status).toBe(400);
  });

  it("only the creator changes a shared manual event", async () => {
    const a = await login();
    const b = await login();
    await post(a.cookie, body);
    // b tracks it too and brings another probable setlist
    await post(b.cookie, {
      ...body,
      probableSetlists: [{ ...body.probableSetlists[0], act: "Face" }],
    });
    const created = await ConcertEventModel.findOne({ key: KEY }).lean();
    expect(String(created!.createdBy)).toBe(String(a.user._id));
    expect(created!.setlists["Face"]).toBeUndefined();

    const edit = { ...body, title: "Hijacked" };
    delete (edit as Partial<typeof body>).sourceUrl;
    delete (edit as Partial<typeof body>).probableSetlists;
    const events = `/tunelore/concerts/events/${KEY}`;
    const tries = (c: string) => [
      request(app).put(`${events}/manual`).set("Cookie", c).send(edit),
      request(app)
        .put(`${events}/festival`)
        .set("Cookie", c)
        .send({ name: "Hijacked" }),
      request(app).delete(`${events}/festival`).set("Cookie", c),
      request(app)
        .post(`${events}/hide-stage`)
        .set("Cookie", c)
        .send({ venueId: "v" }),
    ];
    const poster = (c: string, image: Buffer) =>
      request(app)
        .post(`${events}/poster`)
        .set("Cookie", c)
        .attach("file", image, "p.png");
    const image = await png(300, 400);
    expect((await poster(b.cookie, image)).status).toBe(403);
    expect((await poster(a.cookie, image)).status).toBe(200);
    for (const r of await Promise.all(tries(b.cookie)))
      expect(r.status).toBe(403);
    expect((await ConcertEventModel.findOne({ key: KEY }).lean())!.title).toBe(
      body.title,
    );
    for (const r of await Promise.all(tries(a.cookie)))
      expect(r.status).toBeLessThan(300);
  });

  it("a manual event without a creator is edited by any user tracking it", async () => {
    const a = await login();
    const b = await login();
    await post(a.cookie, body);
    await post(b.cookie, body);
    await ConcertEventModel.updateOne(
      { key: KEY },
      { $unset: { createdBy: 1 } },
    );
    const edit = { ...body, title: "Underground 2010" };
    delete (edit as Partial<typeof body>).sourceUrl;
    delete (edit as Partial<typeof body>).probableSetlists;
    const r = await request(app)
      .put(`/tunelore/concerts/events/${KEY}/manual`)
      .set("Cookie", b.cookie)
      .send(edit);
    expect(r.status).toBe(200);
    expect(r.body.title).toBe("Underground 2010");
  });
});

describe("CORS", () => {
  // The client is served from another origin; a method missing here fails
  // silently in the browser (2026-11-07: every entry PATCH was refused).
  it("allows PATCH in the preflight", async () => {
    const r = await request(app)
      .options("/tunelore/concerts/entries/x")
      .set("Origin", "https://tunelore.example")
      .set("Access-Control-Request-Method", "PATCH");
    expect(r.headers["access-control-allow-methods"]).toContain("PATCH");
  });
});
