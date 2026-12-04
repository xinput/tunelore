import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { app } from "../../../src/app";
import type { User } from "../../../src/database/schemas/user";
import { HttpError } from "../../../src/tools/apis/queueHttpClient";
import { SpotifyAPI } from "../../../src/tools/apis/spotifyApi";
import { authCookie, makeUser, playTrack, useMemoryMongo } from "../helpers";

vi.mock("../../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));

useMemoryMongo();

const BASE = "/tunelore/wrapped";
const YEAR = new Date().getUTCFullYear();

function stubSpotify() {
  return {
    create: vi
      .spyOn(SpotifyAPI.prototype, "createPrivatePlaylist")
      .mockResolvedValue("pl1"),
    replace: vi
      .spyOn(SpotifyAPI.prototype, "replacePlaylist")
      .mockResolvedValue(),
    add: vi
      .spyOn(SpotifyAPI.prototype, "addTracksToPlaylist")
      .mockResolvedValue(),
    details: vi
      .spyOn(SpotifyAPI.prototype, "setPlaylistDetails")
      .mockResolvedValue(),
    cover: vi
      .spyOn(SpotifyAPI.prototype, "setPlaylistCover")
      .mockResolvedValue(),
    library: vi
      .spyOn(SpotifyAPI.prototype, "saveToLibrary")
      .mockResolvedValue(),
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

async function setup(): Promise<{ user: User; cookie: string }> {
  const user = await makeUser({
    settings: { timezone: "UTC", dateFormat: "default" } as User["settings"],
    firstListenedAt: new Date(Date.UTC(YEAR - 1, 0, 2)),
  });
  // A minute ago, so the play is in the current year (UTC) unless the test
  // runs in the first minute of the year.
  await playTrack(user._id, "t1", "a1", [new Date(Date.now() - 60_000)]);
  return { user, cookie: await authCookie(user._id.toString()) };
}

describe("wrapped routes", () => {
  it("lists available years", async () => {
    const { cookie } = await setup();
    const res = await request(app).get(`${BASE}/years`).set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ years: [YEAR], current: YEAR });
  });

  it("lists only years with plays", async () => {
    const user = await makeUser({
      settings: { timezone: "UTC", dateFormat: "default" } as User["settings"],
      firstListenedAt: new Date(Date.UTC(YEAR - 2, 0, 2)),
    });
    await playTrack(user._id, "t1", "a1", [new Date(Date.UTC(YEAR - 2, 5, 1))]);
    const cookie = await authCookie(user._id.toString());
    const res = await request(app).get(`${BASE}/years`).set("Cookie", cookie);
    expect(res.body).toEqual({ years: [YEAR - 2], current: YEAR });
  });

  it("returns WrappedData for a year with plays", async () => {
    const { cookie } = await setup();
    const res = await request(app).get(`${BASE}/${YEAR}`).set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      year: YEAR,
      partial: true,
      totalPlays: 1,
    });
  });

  it("answers 400 for /wrapped/abc", async () => {
    const { cookie } = await setup();
    const res = await request(app).get(`${BASE}/abc`).set("Cookie", cookie);
    expect(res.status).toBe(400);
  });

  it("answers 422 for a year without plays", async () => {
    const { cookie } = await setup();
    const res = await request(app).get(`${BASE}/2099`).set("Cookie", cookie);
    expect(res.status).toBe(422);
    expect(res.body).toEqual({ reason: "no_plays" });
  });

  it("answers 401 without login", async () => {
    const res = await request(app).get(`${BASE}/years`);
    expect(res.status).toBe(401);
  });

  it("playlist GET is null before the first save", async () => {
    const { cookie } = await setup();
    const res = await request(app)
      .get(`${BASE}/${YEAR}/playlist`)
      .set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body).toBeNull();
  });

  it("POST builds the playlist and GET then returns it", async () => {
    const { cookie } = await setup();
    const spotify = stubSpotify();
    const post = await request(app)
      .post(`${BASE}/${YEAR}/playlist`)
      .set("Cookie", cookie);
    expect(post.status).toBe(200);
    expect(post.body).toMatchObject({
      year: YEAR,
      playlistId: "pl1",
      lastTrackCount: 1,
    });
    expect(spotify.replace).toHaveBeenCalledWith("pl1", ["spotify:track:t1"]);
    const get = await request(app)
      .get(`${BASE}/${YEAR}/playlist`)
      .set("Cookie", cookie);
    expect(get.body).toMatchObject({ year: YEAR, playlistId: "pl1" });
  });

  it("POST answers 422 for a year without plays", async () => {
    const { cookie } = await setup();
    stubSpotify();
    const res = await request(app)
      .post(`${BASE}/2099/playlist`)
      .set("Cookie", cookie);
    expect(res.status).toBe(422);
  });

  it("POST maps a Spotify HttpError to 400 with spotifyStatus", async () => {
    const { cookie } = await setup();
    const spotify = stubSpotify();
    spotify.create.mockRejectedValue(
      new HttpError({ status: 403, statusText: "Forbidden", body: "" }),
    );
    const res = await request(app)
      .post(`${BASE}/${YEAR}/playlist`)
      .set("Cookie", cookie);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ spotifyStatus: 403 });
  });
});

describe("time machine route", () => {
  it("returns the earlier years", async () => {
    const { user, cookie } = await setup();
    await playTrack(user._id, "t0", "a0", [new Date(Date.UTC(YEAR - 1, 5, 1))]);
    const res = await request(app)
      .get(`${BASE}/${YEAR}/time-machine`)
      .set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body.years.length).toBeGreaterThan(0);
    expect(res.body.years[0]).toMatchObject({
      year: YEAR - 1,
      topArtist: { name: expect.any(String) },
      fact: { kind: expect.any(String) },
    });
  });

  it("needs login", async () => {
    const res = await request(app).get(`${BASE}/${YEAR}/time-machine`);
    expect(res.status).toBe(401);
  });
});
