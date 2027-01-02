import { Types } from "mongoose";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as webpush from "web-push";

import { app } from "../../src/app";
import { HttpError } from "../../src/tools/apis/queueHttpClient";
import { SpotifyAPI } from "../../src/tools/apis/spotifyApi";
import { logger } from "../../src/tools/logger";
import {
  EventModel,
  GlobalModel,
  PushSubscriptionModel,
  ReleaseModel,
  WatchlistModel,
} from "../../src/tunelore/models";
import {
  isSyncRunning,
  isWeeklyBuildRunning,
  triggerSync,
  triggerWeeklyBuild,
} from "../../src/tunelore/scheduler";
import { updateSettings } from "../../src/tunelore/settings";
import {
  authCookie,
  eventFixture,
  makeUser,
  releaseFixture,
  useMemoryMongo,
} from "./helpers";

// web-push 4 is ESM with named exports only (no default export).
vi.mock("web-push", () => ({
  generateVAPIDKeys: vi.fn(() => ({ publicKey: "pub", privateKey: "priv" })),
  setVapidDetails: vi.fn(),
  sendNotification: vi.fn(),
}));
vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));

vi.mock("../../src/tunelore/scheduler", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/tunelore/scheduler")>()),
  triggerSync: vi.fn(),
  triggerWeeklyBuild: vi.fn(),
  isSyncRunning: vi.fn(() => false),
  isWeeklyBuildRunning: vi.fn(() => false),
}));

useMemoryMongo();

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(webpush.generateVAPIDKeys).mockClear();
});

const ALBUM = "spotify:album:4aawyAB9vmqN3uQ7FjRGTy";
const SUB = {
  endpoint: "https://203.0.113.9/abc",
  keys: { p256dh: "p", auth: "a" },
};

async function login() {
  const user = await makeUser();
  return { user, cookie: await authCookie(user._id.toString()) };
}

function watch(
  userId: Types.ObjectId,
  ids: string[],
  followScopeMissing = false,
) {
  return WatchlistModel.create({
    userId,
    followedIds: ids,
    playedIds: [],
    names: Object.fromEntries(ids.map((i) => [i, i.toUpperCase()])),
    followScopeMissing,
    updatedAt: new Date(),
  });
}

const routes: [string, string][] = [
  ["get", "/tunelore/releases"],
  ["get", "/tunelore/events"],
  ["get", "/tunelore/artist/a/radar"],
  ["get", "/tunelore/settings"],
  ["put", "/tunelore/settings"],
  ["get", "/tunelore/push/key"],
  ["get", "/tunelore/push/prompt"],
  ["post", "/tunelore/push/prompt"],
  ["post", "/tunelore/push/subscribe"],
  ["delete", "/tunelore/push/subscribe"],
  ["post", "/tunelore/notify/test"],
  ["post", "/tunelore/play"],
  ["post", "/tunelore/sync"],
  ["post", "/tunelore/weekly/build"],
  ["post", "/tunelore/events/hide"],
  ["post", "/tunelore/events/unhide"],
  ["get", "/tunelore/events/hidden"],
  ["get", "/tunelore/artists/untracked"],
  ["post", "/tunelore/artists/a1/untrack"],
  ["delete", "/tunelore/artists/a1/untrack"],
];

describe("auth", () => {
  it.each(routes)("%s %s rejects unauthenticated requests", async (m, path) => {
    const res = await (request(app) as any)[m](path);
    expect(res.status).toBe(401);
  });
});

describe("settings", () => {
  it("PUT /tunelore/settings validates and saves", async () => {
    const { cookie } = await login();
    const bad = await request(app)
      .put("/tunelore/settings")
      .set("Cookie", cookie)
      .send({ events: { intervalHours: 5 } });
    expect(bad.status).toBe(400);
    const ok = await request(app)
      .put("/tunelore/settings")
      .set("Cookie", cookie)
      .send({ scope: { playThreshold: 10 } });
    expect(ok.status).toBe(200);
    expect(ok.body.settings.scope.playThreshold).toBe(10);
    expect(ok.body.followScopeMissing).toBe(false);
  });

  it("PUT /tunelore/settings rejects weekly caps above the stored total", async () => {
    const { user, cookie } = await login();
    await updateSettings(user._id, { weekly: { total: 30, topCap: 10 } });
    const res = await request(app)
      .put("/tunelore/settings")
      .set("Cookie", cookie)
      .send({ weekly: { topCap: 20 } });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ code: "WEEKLY_CAPS_EXCEED_TOTAL" });
  });

  it("PUT /tunelore/settings saves a weekly patch within the total", async () => {
    const { cookie } = await login();
    const res = await request(app)
      .put("/tunelore/settings")
      .set("Cookie", cookie)
      .send({ weekly: { enabled: true, topCap: 10 } });
    expect(res.status).toBe(200);
    expect(res.body.settings.weekly.enabled).toBe(true);
    expect(res.body.settings.weekly.topCap).toBe(10);
  });

  it("GET /tunelore/settings strips Mongo internals", async () => {
    const { cookie } = await login();
    const res = await request(app)
      .get("/tunelore/settings")
      .set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body.settings.scope).toEqual({
      playThreshold: 20,
      windowDays: 180,
    });
    for (const key of ["_id", "__v", "userId"]) {
      expect(res.body.settings).not.toHaveProperty(key);
    }
  });

  it("GET /tunelore/settings reports followScopeMissing", async () => {
    const { user, cookie } = await login();
    await watch(user._id, ["a"], true);
    const res = await request(app)
      .get("/tunelore/settings")
      .set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body.followScopeMissing).toBe(true);
  });
});

describe("feeds", () => {
  it("GET /tunelore/releases returns the caller's feed only", async () => {
    const a = await login();
    const b = await login();
    await watch(a.user._id, ["a"]);
    await watch(b.user._id, ["b"]);
    await ReleaseModel.create([
      releaseFixture("r1", { artistId: "a" }),
      releaseFixture("r2", { artistId: "b" }),
    ]);
    const res = await request(app)
      .get("/tunelore/releases")
      .set("Cookie", a.cookie);
    expect(res.status).toBe(200);
    expect(res.body.map((r: { id: string }) => r.id)).toEqual(["r1"]);
    expect(res.body[0].reasons).toEqual({ followed: true, plays: 0 });
  });

  it("GET /tunelore/events returns upcoming events near the caller", async () => {
    const { user, cookie } = await login();
    await updateSettings(user._id, { events: { lat: 51.2277, lon: 6.7735 } });
    await watch(user._id, ["a"]);
    await EventModel.create(
      eventFixture("e1", { datetime: "2999-01-01T20:00:00" }),
    );
    const res = await request(app)
      .get("/tunelore/events")
      .set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
  });

  it("GET /tunelore/artist/:id/radar returns releases and events", async () => {
    const { cookie } = await login();
    await ReleaseModel.create(releaseFixture("r1", { artistId: "a" }));
    const res = await request(app)
      .get("/tunelore/artist/a/radar")
      .set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body.releases.map((r: { id: string }) => r.id)).toEqual(["r1"]);
    expect(res.body.events).toEqual([]);
  });
});

describe("push", () => {
  it("GET /tunelore/push/key creates and returns the VAPID public key", async () => {
    const { cookie } = await login();
    const first = await request(app)
      .get("/tunelore/push/key")
      .set("Cookie", cookie);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ publicKey: "pub" });
    const second = await request(app)
      .get("/tunelore/push/key")
      .set("Cookie", cookie);
    expect(second.body).toEqual({ publicKey: "pub" });
    expect(webpush.generateVAPIDKeys).toHaveBeenCalledTimes(1);
    expect((await GlobalModel.findOne({}))?.vapidPublicKey).toBe("pub");
  });

  it("push subscribe stores and unsubscribe removes only own endpoint", async () => {
    const a = await login();
    const b = await login();
    const sub = await request(app)
      .post("/tunelore/push/subscribe")
      .set("Cookie", a.cookie)
      .send(SUB);
    expect(sub.status).toBe(201);
    expect(await PushSubscriptionModel.countDocuments()).toBe(1);

    const other = await request(app)
      .delete("/tunelore/push/subscribe")
      .set("Cookie", b.cookie)
      .send({ endpoint: SUB.endpoint });
    expect(other.status).toBe(204);
    expect(await PushSubscriptionModel.countDocuments()).toBe(1);

    const own = await request(app)
      .delete("/tunelore/push/subscribe")
      .set("Cookie", a.cookie)
      .send({ endpoint: SUB.endpoint });
    expect(own.status).toBe(204);
    expect(await PushSubscriptionModel.countDocuments()).toBe(0);
  });

  it.each(["http://push.example/abc", "https://192.168.1.5/abc", "nope"])(
    "refuses to post to %s",
    async (endpoint) => {
      const { cookie } = await login();
      const res = await request(app)
        .post("/tunelore/push/subscribe")
        .set("Cookie", cookie)
        .send({ ...SUB, endpoint });
      expect(res.status).toBe(400);
      expect(await PushSubscriptionModel.countDocuments()).toBe(0);
    },
  );

  it("subscribing the same endpoint again updates user and keys", async () => {
    const a = await login();
    const b = await login();
    await request(app)
      .post("/tunelore/push/subscribe")
      .set("Cookie", a.cookie)
      .send(SUB);
    const res = await request(app)
      .post("/tunelore/push/subscribe")
      .set("Cookie", b.cookie)
      .send({ ...SUB, keys: { p256dh: "p2", auth: "a2" } });
    expect(res.status).toBe(201);
    const docs = await PushSubscriptionModel.find().lean();
    expect(docs).toHaveLength(1);
    expect(docs[0]!.userId.toString()).toBe(b.user._id.toString());
    expect(docs[0]!.keys).toEqual({ p256dh: "p2", auth: "a2" });
  });

  it("subscribe rejects an invalid body", async () => {
    const { cookie } = await login();
    const res = await request(app)
      .post("/tunelore/push/subscribe")
      .set("Cookie", cookie)
      .send({ endpoint: "not a url", keys: { p256dh: "", auth: "a" } });
    expect(res.status).toBe(400);
    expect(await PushSubscriptionModel.countDocuments()).toBe(0);
  });

  it("POST /tunelore/notify/test reports delivery counts", async () => {
    const { cookie } = await login();
    const res = await request(app)
      .post("/tunelore/notify/test")
      .set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ push: 0, ntfy: false });
  });
});

describe("play", () => {
  it("POST /tunelore/play rejects a non-album uri", async () => {
    const { cookie } = await login();
    const spy = vi.spyOn(SpotifyAPI.prototype, "playContext");
    const res = await request(app)
      .post("/tunelore/play")
      .set("Cookie", cookie)
      .send({ uri: "spotify:track:4aawyAB9vmqN3uQ7FjRGTy" });
    expect(res.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  it("starts the album and answers 204", async () => {
    const { cookie } = await login();
    const spy = vi
      .spyOn(SpotifyAPI.prototype, "playContext")
      .mockResolvedValue(undefined);
    const res = await request(app)
      .post("/tunelore/play")
      .set("Cookie", cookie)
      .send({ uri: ALBUM });
    expect(res.status).toBe(204);
    expect(spy).toHaveBeenCalledWith(ALBUM);
  });

  it("maps a Spotify HttpError to 400 with spotifyStatus", async () => {
    const { cookie } = await login();
    vi.spyOn(SpotifyAPI.prototype, "playContext").mockRejectedValue(
      new HttpError({ status: 404, statusText: "Not Found", body: "" }),
    );
    const res = await request(app)
      .post("/tunelore/play")
      .set("Cookie", cookie)
      .send({ uri: ALBUM });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ spotifyStatus: 404 });
  });
});

describe("sync", () => {
  beforeEach(() => {
    vi.mocked(triggerSync).mockReset();
  });

  it("POST /tunelore/sync starts a sync and answers 202 at once", async () => {
    const { cookie, user } = await login();
    vi.mocked(triggerSync).mockReturnValue(new Promise<void>(() => {}));
    const res = await request(app).post("/tunelore/sync").set("Cookie", cookie);
    expect(res.status).toBe(202);
    expect(triggerSync).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(triggerSync).mock.calls[0]![0])).toBe(
      user._id.toString(),
    );
  });

  it("POST /tunelore/weekly/build starts a rebuild and answers 202 at once", async () => {
    const { cookie, user } = await login();
    vi.mocked(triggerWeeklyBuild).mockReturnValue(new Promise<void>(() => {}));
    const res = await request(app)
      .post("/tunelore/weekly/build")
      .set("Cookie", cookie);
    expect(res.status).toBe(202);
    expect(String(vi.mocked(triggerWeeklyBuild).mock.calls[0]![0])).toBe(
      user._id.toString(),
    );
  });

  it("POST /tunelore/sync answers 409 while the user's sync runs", async () => {
    const { cookie } = await login();
    vi.mocked(isSyncRunning).mockReturnValueOnce(true);
    const res = await request(app).post("/tunelore/sync").set("Cookie", cookie);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ reason: "running" });
    expect(triggerSync).not.toHaveBeenCalled();
  });

  it("POST /tunelore/weekly/build answers 409 while a build runs", async () => {
    const { cookie } = await login();
    vi.mocked(triggerWeeklyBuild).mockClear();
    vi.mocked(isWeeklyBuildRunning).mockReturnValueOnce(true);
    const res = await request(app)
      .post("/tunelore/weekly/build")
      .set("Cookie", cookie);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ reason: "running" });
    expect(triggerWeeklyBuild).not.toHaveBeenCalled();
  });

  it("POST /tunelore/sync logs a failing sync", async () => {
    const { cookie } = await login();
    const err = new Error("boom");
    vi.mocked(triggerSync).mockRejectedValue(err);
    const res = await request(app).post("/tunelore/sync").set("Cookie", cookie);
    expect(res.status).toBe(202);
    await vi.waitFor(() =>
      expect(logger.error).toHaveBeenCalledWith("Tunelore: sync failed", err),
    );
  });
});

describe("hidden events routes", () => {
  it("hides, lists and restores an event for the caller", async () => {
    const { cookie } = await login();
    // The route lists from the real date, so the event must stay in the future.
    await EventModel.create(
      eventFixture("e1", {
        eventName: "Show",
        datetime: "2099-11-01T20:00:00",
      }),
    );
    const hide = await request(app)
      .post("/tunelore/events/hide")
      .set("Cookie", cookie)
      .send({ eventIds: ["e1"] });
    expect(hide.status).toBe(200);
    expect(hide.body).toEqual({ hidden: 1 });
    const list = await request(app)
      .get("/tunelore/events/hidden")
      .set("Cookie", cookie);
    expect(list.body).toEqual([
      expect.objectContaining({ eventId: "e1", eventName: "Show" }),
    ]);
    const restore = await request(app)
      .post("/tunelore/events/unhide")
      .set("Cookie", cookie)
      .send({ eventIds: ["e1"] });
    expect(restore.body).toEqual({ restored: 1 });
  });

  it("rejects an empty or oversized id list", async () => {
    const { cookie } = await login();
    for (const eventIds of [
      [],
      Array.from({ length: 101 }, (_, i) => `e${i}`),
    ]) {
      const res = await request(app)
        .post("/tunelore/events/hide")
        .set("Cookie", cookie)
        .send({ eventIds });
      expect(res.status).toBe(400);
    }
  });
});

describe("untracked artists routes", () => {
  it("untracks, lists and tracks an artist again for the caller", async () => {
    const { cookie } = await login();
    const untrack = await request(app)
      .post("/tunelore/artists/a1/untrack")
      .set("Cookie", cookie)
      .send({ name: "Artist One" });
    expect(untrack.status).toBe(204);
    const list = await request(app)
      .get("/tunelore/artists/untracked")
      .set("Cookie", cookie);
    expect(list.body).toEqual([
      expect.objectContaining({ artistId: "a1", artistName: "Artist One" }),
    ]);
    const retrack = await request(app)
      .delete("/tunelore/artists/a1/untrack")
      .set("Cookie", cookie);
    expect(retrack.status).toBe(204);
    const after = await request(app)
      .get("/tunelore/artists/untracked")
      .set("Cookie", cookie);
    expect(after.body).toEqual([]);
  });

  it("requires an artist name to untrack", async () => {
    const { cookie } = await login();
    const res = await request(app)
      .post("/tunelore/artists/a1/untrack")
      .set("Cookie", cookie)
      .send({});
    expect(res.status).toBe(400);
  });
});

describe("artist search", () => {
  it("GET /tunelore/artists/search returns Spotify artists", async () => {
    const { cookie } = await login();
    const spy = vi
      .spyOn(SpotifyAPI.prototype, "searchArtists")
      .mockResolvedValue([{ id: "a1", name: "Caliban", image: null }]);
    const res = await request(app)
      .get("/tunelore/artists/search")
      .query({ q: "Caliban" })
      .set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: "a1", name: "Caliban", image: null }]);
    expect(spy).toHaveBeenCalledWith("Caliban");
  });

  it("rejects an empty or too long query", async () => {
    const { cookie } = await login();
    const spy = vi.spyOn(SpotifyAPI.prototype, "searchArtists");
    for (const q of ["", " ", "x".repeat(101)]) {
      const res = await request(app)
        .get("/tunelore/artists/search")
        .query({ q })
        .set("Cookie", cookie);
      expect(res.status).toBe(400);
    }
    expect(spy).not.toHaveBeenCalled();
  });
});
