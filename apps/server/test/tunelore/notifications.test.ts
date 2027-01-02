import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as webpush from "web-push";

import { deliverNew } from "../../src/tunelore/alerts";
import {
  AlertModel,
  GlobalModel,
  PushSubscriptionModel,
  SettingsModel,
  type TlSettings,
} from "../../src/tunelore/models";
import {
  BURST_LIMIT,
  eventPayload,
  initVapid,
  notify,
  releasePayload,
  sendNtfy,
  sendPush,
  sendTest,
  summaryPayload,
} from "../../src/tunelore/notifications";
import { ntfyUrlError } from "../../src/tunelore/publicUrl";
import { setBaseline, updateSettings } from "../../src/tunelore/settings";
import {
  eventFixture,
  makeUser,
  releaseFixture,
  stubFetch,
  useMemoryMongo,
} from "./helpers";

// web-push 4 is ESM with named exports only (no default export).
vi.mock("web-push", () => ({
  generateVAPIDKeys: vi.fn(() => ({ publicKey: "pub", privateKey: "priv" })),
  setVapidDetails: vi.fn(),
  sendNotification: vi.fn(),
}));
// The ntfy hosts below do not resolve here; publicUrl.test.ts covers the check.
vi.mock("../../src/tunelore/publicUrl", () => ({
  ntfyUrlError: vi.fn(async () => null),
  isPublicUrl: vi.fn(async (url: string) => !url.includes("192.168.")),
}));
vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../src/tools/env", () => ({
  get: vi.fn(() => "https://tunelore.example"),
  getWithDefault: vi.fn((_k: string, d: unknown) => d),
}));

useMemoryMongo();

beforeEach(() => {
  vi.mocked(webpush.sendNotification).mockReset();
  vi.mocked(webpush.sendNotification).mockResolvedValue({
    statusCode: 201,
    body: "",
    headers: {},
  });
  vi.mocked(webpush.generateVAPIDKeys).mockClear();
  vi.mocked(webpush.setVapidDetails).mockClear();
});

async function userWithSub(endpoint = "https://push/1") {
  const u = await makeUser();
  await PushSubscriptionModel.create({
    userId: u._id,
    endpoint,
    keys: { p256dh: "k", auth: "a" },
    createdAt: new Date(),
  });
  return u;
}

function ntfySettings(url: string | null, topic: string | null): TlSettings {
  return { ntfy: { url, topic } } as TlSettings;
}

const sentTitles = () =>
  vi
    .mocked(webpush.sendNotification)
    .mock.calls.map((c) => JSON.parse(c[1] as string).title as string);

describe("payloads", () => {
  it("releasePayload formats title, image and deep link", () => {
    const p = releasePayload({
      ...releaseFixture("r1", { coverUrl: "https://img/r1.jpg" }),
      type: "single",
      artistName: "Björk",
      title: "Atopos",
      spotifyUri: "spotify:album:r1",
    });
    expect(p).toEqual({
      title: "New single: Björk – Atopos",
      body: "",
      image: "https://img/r1.jpg",
      uri: "spotify:album:r1",
      url: "https://open.spotify.com/album/r1",
      tag: "r1",
    });
  });

  it("releasePayload labels EP and album", () => {
    expect(
      releasePayload(
        releaseFixture("a", { type: "ep", artistName: "X", title: "Y" }),
      ).title,
    ).toBe("New EP: X – Y");
    expect(
      releasePayload(
        releaseFixture("b", { type: "album", artistName: "X", title: "Y" }),
      ).title,
    ).toBe("New album: X – Y");
  });

  it("eventPayload formats title, body and prefers the ticket url", () => {
    const p = eventPayload(
      eventFixture("e1", {
        artistName: "Radiohead",
        venueCity: "Düsseldorf",
        venueName: "Merkur Arena",
        datetime: "2026-11-01T20:00:00",
        ticketUrl: "https://tickets/e1",
        eventUrl: "https://events/e1",
        thumbUrl: "https://img/e1.jpg",
      }),
    );
    expect(p).toEqual({
      title: "Radiohead @ Düsseldorf",
      body: "Sun 1 Nov · Merkur Arena",
      url: "https://tickets/e1",
      image: "https://img/e1.jpg",
      tag: "e1",
    });
  });

  it("eventPayload falls back to the event url", () => {
    const p = eventPayload(
      eventFixture("e2", { ticketUrl: null, eventUrl: "https://events/e2" }),
    );
    expect(p.url).toBe("https://events/e2");
  });

  it("summaryPayload points at the releases and concerts pages", () => {
    expect(summaryPayload("release", 7)).toEqual({
      title: "7 new releases",
      body: "Open Tunelore to see them",
      url: "https://tunelore.example/releases",
      tag: "summary-release",
    });
    expect(summaryPayload("event", 6)).toEqual({
      title: "6 new concerts",
      body: "Open Tunelore to see them",
      url: "https://tunelore.example/concerts",
      tag: "summary-event",
    });
  });
});

describe("initVapid", () => {
  it("stores keys once", async () => {
    expect(await initVapid()).toBe("pub");
    expect(await initVapid()).toBe("pub");
    expect(webpush.generateVAPIDKeys).toHaveBeenCalledTimes(1);
    const g = await GlobalModel.findOne().lean();
    expect(g).toMatchObject({ vapidPublicKey: "pub", vapidPrivateKey: "priv" });
  });

  it("uses the https client origin as subject", async () => {
    await initVapid();
    expect(webpush.setVapidDetails).toHaveBeenCalledWith(
      "https://tunelore.example",
      "pub",
      "priv",
    );
  });

  it("falls back to mailto for a non-https client endpoint", async () => {
    const env = await import("../../src/tools/env");
    vi.mocked(env.get).mockReturnValueOnce("http://localhost:3000");
    await initVapid();
    expect(webpush.setVapidDetails).toHaveBeenCalledWith(
      "mailto:tunelore@localhost",
      "pub",
      "priv",
    );
  });

  it("concurrent calls agree on one key pair", async () => {
    vi.mocked(webpush.generateVAPIDKeys)
      .mockReturnValueOnce({ publicKey: "pub1", privateKey: "priv1" })
      .mockReturnValueOnce({ publicKey: "pub2", privateKey: "priv2" });
    const [a, b] = await Promise.all([initVapid(), initVapid()]);
    expect(a).toBe(b);
    const g = await GlobalModel.findOne().lean();
    expect(g!.vapidPublicKey).toBe(a);
    expect(
      vi.mocked(webpush.setVapidDetails).mock.calls.map((c) => c[2]),
    ).toEqual(Array(2).fill(g!.vapidPrivateKey));
  });
});

describe("notify", () => {
  it("BURST_LIMIT is 5", () => {
    expect(BURST_LIMIT).toBe(5);
  });

  it("more than 5 alerts send one summary", async () => {
    const u = await userWithSub();
    await notify(
      u._id,
      "release",
      Array.from({ length: 7 }, (_, i) => releaseFixture(`r${i}`)),
    );
    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
    expect(sentTitles()).toEqual(["7 new releases"]);
  });

  it("more than 5 events send one concerts summary", async () => {
    const u = await userWithSub();
    await notify(
      u._id,
      "event",
      Array.from({ length: 6 }, (_, i) => eventFixture(`e${i}`)),
    );
    expect(sentTitles()).toEqual(["6 new concerts"]);
  });

  it("exactly 5 alerts send 5 notifications", async () => {
    const u = await userWithSub();
    await notify(
      u._id,
      "release",
      Array.from({ length: 5 }, (_, i) => releaseFixture(`r${i}`)),
    );
    expect(webpush.sendNotification).toHaveBeenCalledTimes(5);
  });

  it("sends the same payloads to ntfy with kind-specific tags", async () => {
    const u = await makeUser();
    await SettingsModel.create({
      userId: u._id,
      ntfy: { url: "https://ntfy.sh", topic: "t" },
    });
    const f = stubFetch(() => new Response(""));
    await notify(u._id, "event", [eventFixture("e1")]);
    await notify(u._id, "release", [releaseFixture("r1")]);
    const tags = f.mock.calls.map((c) =>
      new Headers(c[1]!.headers).get("Tags"),
    );
    expect(tags).toEqual(["microphone", "musical_note"]);
  });

  it("ntfy failure does not block push", async () => {
    const u = await userWithSub();
    await SettingsModel.create({
      userId: u._id,
      ntfy: { url: "https://ntfy.sh", topic: "t" },
    });
    stubFetch(() => {
      throw new Error("ntfy down");
    });
    await expect(
      notify(u._id, "release", [releaseFixture("r1")]),
    ).resolves.toBeUndefined();
    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
  });

  it("push failure does not block ntfy", async () => {
    const u = await userWithSub();
    await SettingsModel.create({
      userId: u._id,
      ntfy: { url: "https://ntfy.sh", topic: "t" },
    });
    const f = stubFetch(() => new Response(""));
    vi.mocked(webpush.sendNotification).mockRejectedValue(
      Object.assign(new Error("boom"), { statusCode: 500 }),
    );
    await expect(
      notify(u._id, "release", [releaseFixture("r1")]),
    ).resolves.toBeUndefined();
    expect(f).toHaveBeenCalledTimes(1);
  });
});

it("sendPush never posts to an address on the LAN", async () => {
  const u = await userWithSub("https://192.168.1.5/push");
  expect(await sendPush(u._id, summaryPayload("release", 6))).toBe(0);
  expect(webpush.sendNotification).not.toHaveBeenCalled();
});

describe("notify delivery", () => {
  const broken = Object.assign(new Error("boom"), { statusCode: 500 });

  it("throws when no channel took anything, so the alert is sent again", async () => {
    const u = await userWithSub();
    vi.mocked(webpush.sendNotification).mockRejectedValue(broken);
    await expect(
      notify(u._id, "release", [releaseFixture("r1")]),
    ).rejects.toThrow(/no release alert/);

    await setBaseline(u._id, "release", new Date());
    const items = [releaseFixture("r1")];
    await deliverNew(u._id, "release", items, notify);
    expect(await AlertModel.countDocuments()).toBe(0);
    vi.mocked(webpush.sendNotification).mockResolvedValue({
      statusCode: 201,
      body: "",
      headers: {},
    });
    expect((await deliverNew(u._id, "release", items, notify)).sent).toBe(1);
    expect(await AlertModel.countDocuments()).toBe(1);
  });

  it("does not throw without channels or with only a gone subscription", async () => {
    const none = await makeUser();
    await notify(none._id, "release", [releaseFixture("r1")]);
    const gone = await userWithSub();
    vi.mocked(webpush.sendNotification).mockRejectedValue(
      Object.assign(new Error("gone"), { statusCode: 410 }),
    );
    await notify(gone._id, "release", [releaseFixture("r1")]);
  });

  it("gives up on a push service that never answers", async () => {
    const u = await userWithSub();
    vi.mocked(webpush.sendNotification).mockReturnValue(new Promise(() => {}));
    const timeout = vi
      .spyOn(globalThis, "setTimeout")
      .mockImplementation(((fn: () => void, ms?: number) =>
        ms === 10_000
          ? setImmediate(fn)
          : setInterval(() => {}, 1e6).unref()) as never);
    try {
      expect(await sendPush(u._id, summaryPayload("release", 6))).toBe(0);
    } finally {
      timeout.mockRestore();
    }
    expect(vi.mocked(webpush.sendNotification).mock.calls[0]![2]).toMatchObject(
      { timeout: 10_000 },
    );
  });
});

describe("sendPush", () => {
  it("returns the delivered count", async () => {
    const u = await userWithSub("https://push/1");
    await PushSubscriptionModel.create({
      userId: u._id,
      endpoint: "https://push/2",
      keys: { p256dh: "k", auth: "a" },
    });
    expect(await sendPush(u._id, summaryPayload("release", 6))).toBe(2);
  });

  it("only sends to the given user's subscriptions", async () => {
    await userWithSub("https://push/other");
    const u = await userWithSub("https://push/mine");
    expect(await sendPush(u._id, summaryPayload("release", 6))).toBe(1);
    expect(vi.mocked(webpush.sendNotification).mock.calls[0]![0]).toMatchObject(
      { endpoint: "https://push/mine", keys: { p256dh: "k", auth: "a" } },
    );
  });

  it("sends the payload as JSON", async () => {
    const u = await userWithSub();
    const payload = releasePayload(releaseFixture("r1"));
    await sendPush(u._id, payload);
    expect(
      JSON.parse(
        vi.mocked(webpush.sendNotification).mock.calls[0]![1] as string,
      ),
    ).toEqual(payload);
  });

  it.each([410, 404])(
    "deletes a subscription that answers %i",
    async (statusCode) => {
      const u = await userWithSub("https://push/gone");
      vi.mocked(webpush.sendNotification).mockRejectedValueOnce(
        Object.assign(new Error("gone"), { statusCode }),
      );
      expect(await sendPush(u._id, summaryPayload("release", 6))).toBe(0);
      expect(await PushSubscriptionModel.countDocuments()).toBe(0);
    },
  );

  it("keeps a subscription after another error and continues with the rest", async () => {
    const u = await userWithSub("https://push/flaky");
    await PushSubscriptionModel.create({
      userId: u._id,
      endpoint: "https://push/ok",
      keys: { p256dh: "k", auth: "a" },
    });
    vi.mocked(webpush.sendNotification).mockRejectedValueOnce(
      Object.assign(new Error("server"), { statusCode: 500 }),
    );
    expect(await sendPush(u._id, summaryPayload("release", 6))).toBe(1);
    expect(await PushSubscriptionModel.countDocuments()).toBe(2);
  });
});

describe("sendNtfy", () => {
  it("is a no-op without url or topic", async () => {
    const f = stubFetch(() => new Response(""));
    await sendNtfy(ntfySettings(null, "t"), summaryPayload("release", 6));
    await sendNtfy(
      ntfySettings("https://ntfy.sh", null),
      summaryPayload("release", 6),
    );
    expect(f).not.toHaveBeenCalled();
  });

  it("posts body and click header to url/topic", async () => {
    const f = stubFetch(() => new Response(""));
    await sendNtfy(
      ntfySettings("https://ntfy.sh", "mytopic"),
      releasePayload(releaseFixture("r1", { coverUrl: null })),
    );
    const [url, init] = f.mock.calls[0]!;
    expect(String(url)).toBe("https://ntfy.sh/mytopic");
    expect(init!.method).toBe("POST");
    expect(init!.body).toBe("New album: A – Release r1");
    const h = new Headers(init!.headers);
    expect(h.has("Title")).toBe(false);
    expect(h.get("Tags")).toBe("musical_note");
    expect(h.get("Click")).toBe("spotify:album:r1");
    expect(h.has("Attach")).toBe(false);
  });

  it("strips trailing slashes from the ntfy url and sets a timeout signal", async () => {
    const f = stubFetch(() => new Response(""));
    await sendNtfy(
      ntfySettings("https://ntfy.sh//", "mytopic"),
      summaryPayload("release", 6),
    );
    const [url, init] = f.mock.calls[0]!;
    expect(String(url)).toBe("https://ntfy.sh/mytopic");
    expect(init!.signal).toBeInstanceOf(AbortSignal);
  });

  it("refuses redirects", async () => {
    const f = stubFetch(() => new Response(""));
    await sendNtfy(
      ntfySettings("https://ntfy.sh", "t"),
      summaryPayload("release", 6),
    );
    expect(f.mock.calls[0]![1]!.redirect).toBe("error");
  });

  it("does not post to a url the user may not use", async () => {
    vi.mocked(ntfyUrlError).mockResolvedValueOnce("NTFY_URL_NOT_PUBLIC");
    const f = stubFetch(() => new Response(""));
    await expect(
      sendNtfy(
        ntfySettings("http://192.168.1.5", "t"),
        summaryPayload("release", 6),
      ),
    ).rejects.toThrow("NTFY_URL_NOT_PUBLIC");
    expect(f).not.toHaveBeenCalled();
  });

  it("uses the microphone tag for events and omits absent headers", async () => {
    const f = stubFetch(() => new Response(""));
    await sendNtfy(
      ntfySettings("https://ntfy.sh", "t"),
      { title: "T", body: "B", tag: "x" },
      "event",
    );
    const h = new Headers(f.mock.calls[0]![1]!.headers);
    expect(h.get("Tags")).toBe("microphone");
    expect(h.has("Click")).toBe(false);
    expect(h.has("Attach")).toBe(false);
  });

  it("encodes non-ASCII ntfy titles", async () => {
    const f = stubFetch(() => new Response(""));
    await sendNtfy(
      ntfySettings("https://ntfy.sh", "t"),
      {
        title: "Sigur Rós 🎵 @ Reykjavík",
        body: "Fri 3 Oct · Harpa",
        image: "https://img/r.jpg",
        tag: "e",
      },
      "event",
    );
    const headers = new Headers(f.mock.calls[0]![1]!.headers);
    expect(headers.get("Title")).toMatch(/^=\?UTF-8\?B\?.+\?=$/);
    expect(
      Buffer.from(headers.get("Title")!.slice(10, -2), "base64").toString(),
    ).toBe("Sigur Rós 🎵 @ Reykjavík");
    expect(headers.get("Attach")).toBe("https://img/r.jpg");
  });
});

describe("sendNtfy header URLs", () => {
  it("percent-encodes non-Latin-1 Click and Attach urls", async () => {
    const f = stubFetch(() => new Response(""));
    await sendNtfy(ntfySettings("https://ntfy.sh", "t"), {
      title: "T",
      body: "B",
      tag: "x",
      url: "https://tix.example/show/🎸-night",
      image: "https://img.example/ära/🎵.jpg",
    });
    const h = new Headers(f.mock.calls[0]![1]!.headers);
    expect(h.get("Click")).toBe("https://tix.example/show/%F0%9F%8E%B8-night");
    expect(h.get("Attach")).toBe(
      "https://img.example/%C3%A4ra/%F0%9F%8E%B5.jpg",
    );
  });

  it("leaves already encoded and plain urls unchanged", async () => {
    const f = stubFetch(() => new Response(""));
    await sendNtfy(ntfySettings("https://ntfy.sh", "t"), {
      title: "T",
      body: "B",
      tag: "x",
      url: "https://tix.example/show/%F0%9F%8E%B8?q=a%20b",
      image: "https://img.example/r.jpg",
    });
    const h = new Headers(f.mock.calls[0]![1]!.headers);
    expect(h.get("Click")).toBe(
      "https://tix.example/show/%F0%9F%8E%B8?q=a%20b",
    );
    expect(h.get("Attach")).toBe("https://img.example/r.jpg");
  });
});

describe("deliverNew with the default notifier", () => {
  it("sends a web push and an ntfy POST for a new release", async () => {
    const u = await userWithSub();
    await updateSettings(u._id, {
      ntfy: { url: "https://ntfy.example", topic: "tl" },
    });
    await setBaseline(u._id, "release", new Date("2026-09-01T00:00:00Z"));
    const f = stubFetch(() => new Response(""));
    const res = await deliverNew(
      u._id,
      "release",
      [releaseFixture("r1")],
      notify,
    );
    expect(res).toEqual({ baseline: false, sent: 1 });
    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
    expect(sentTitles()).toEqual(["New album: A – Release r1"]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0]![0])).toBe("https://ntfy.example/tl");
    expect(f.mock.calls[0]![1]!.method).toBe("POST");
    expect(
      await AlertModel.countDocuments({ userId: u._id, status: "notified" }),
    ).toBe(1);
  });
});

describe("sendTest", () => {
  it("sends a test push and ntfy and reports both", async () => {
    const u = await userWithSub();
    await SettingsModel.create({
      userId: u._id,
      ntfy: { url: "https://ntfy.sh", topic: "t" },
    });
    const f = stubFetch(() => new Response(""));
    expect(await sendTest(u._id)).toEqual({ push: 1, ntfy: true });
    expect(
      JSON.parse(
        vi.mocked(webpush.sendNotification).mock.calls[0]![1] as string,
      ),
    ).toMatchObject({
      title: "Tunelore",
      body: "Test notification — push is working!",
    });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("reports ntfy false when unconfigured or failing", async () => {
    const u = await makeUser();
    expect(await sendTest(u._id)).toEqual({ push: 0, ntfy: false });
    await SettingsModel.create({
      userId: new Types.ObjectId(),
      ntfy: { url: null, topic: null },
    });
    const v = await makeUser();
    await SettingsModel.create({
      userId: v._id,
      ntfy: { url: "https://ntfy.sh", topic: "t" },
    });
    stubFetch(() => new Response("", { status: 500 }));
    expect((await sendTest(v._id)).ntfy).toBe(false);
  });
});
