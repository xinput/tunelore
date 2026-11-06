import { afterEach, describe, expect, it, vi } from "vitest";

import {
  HttpError,
  QueuedHttpClient,
  QueuedHttpClientFactory,
  requestBudget,
} from "../../src/tools/apis/queueHttpClient";
import { jsonResponse, stubFetch } from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("QueuedHttpClient responses", () => {
  // Spotify answers some writes (e.g. PUT /playlists/{id}) with an empty body.
  it("resolves a 200 with an empty body", async () => {
    stubFetch(() => new Response("", { status: 200 }));
    const client = new QueuedHttpClient("https://api.test", {});
    const res = await client.put("/playlists/p1", {
      data: { description: "x" },
    });
    expect(res.status).toBe(200);
    expect(res.data).toBeNull();
  });

  it("resolves a 204 No Content", async () => {
    stubFetch(() => new Response(null, { status: 204 }));
    const client = new QueuedHttpClient("https://api.test", {});
    const res = await client.put("/me/player/play");
    expect(res.status).toBe(204);
    expect(res.data).toBeNull();
  });

  it("still parses a JSON body", async () => {
    stubFetch(() => jsonResponse({ snapshot_id: "s1" }, 201));
    const client = new QueuedHttpClient("https://api.test", {});
    const res = await client.put("/playlists/p1/tracks", {
      data: { uris: [] },
    });
    expect(res.data).toEqual({ snapshot_id: "s1" });
  });
});

describe("QueuedHttpClient raw bodies", () => {
  // Spotify's playlist cover upload takes base64 text, not JSON.
  it("sends rawBody as-is with its content type", async () => {
    const fetch = stubFetch(() => new Response(null, { status: 202 }));
    const client = new QueuedHttpClient("https://api.test", {
      Authorization: "Bearer t",
    });
    await client.put("/playlists/p1/images", {
      rawBody: "AAAA",
      headers: { "Content-Type": "image/jpeg" },
    });
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(init.body).toBe("AAAA");
    expect(init.headers).toMatchObject({
      Authorization: "Bearer t",
      "Content-Type": "image/jpeg",
    });
  });
});

describe("QueuedHttpClient 429 handling", () => {
  it("retries after a 429 and resolves with the next answer", async () => {
    let calls = 0;
    stubFetch(() =>
      ++calls === 1
        ? new Response("slow down", {
            status: 429,
            headers: { "retry-after": "0" },
          })
        : jsonResponse({ ok: 1 }),
    );
    const client = new QueuedHttpClient("https://api.test", {});
    const res = await client.get("/x");
    expect(res.data).toEqual({ ok: 1 });
    expect(calls).toBe(2);
  });

  it("gives up with the 429 after the last attempt", async () => {
    stubFetch(
      () =>
        new Response("slow down", {
          status: 429,
          headers: { "retry-after": "0" },
        }),
    );
    const client = new QueuedHttpClient("https://api.test", {});
    await expect(
      client.get("/x", { retry429MaxAttempts: 1 }),
    ).rejects.toMatchObject({ status: 429 });
  });

  it("sends every request with a timeout signal", async () => {
    const fetch = stubFetch(() => jsonResponse({}));
    await new QueuedHttpClient("https://api.test", {}).get("/x");
    const init = fetch.mock.calls[0]![1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("QueuedHttpClient low priority", () => {
  it("hands a 429 back with its Retry-After instead of sleeping the queue", async () => {
    stubFetch(
      () =>
        new Response("slow down", {
          status: 429,
          headers: { "retry-after": "120" },
        }),
    );
    const client = new QueuedHttpClient("https://api.test", {});
    const err = await client
      .get("/tracks/t1", { priority: "low" })
      .catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(429);
    expect(err.retryAfterMs).toBe(120_000);
  });

  it("runs after waiting normal requests", async () => {
    const order: string[] = [];
    stubFetch((url) => {
      order.push(url.pathname);
      return jsonResponse({});
    });
    const client = new QueuedHttpClient("https://api.test", {});
    await Promise.all([
      client.get("/first"),
      client.get("/low", { priority: "low" }),
      client.get("/normal"),
    ]);
    expect(order).toEqual(["/first", "/normal", "/low"]);
  });
});

describe("QueuedHttpClient long 429", () => {
  const dailyQuota = () =>
    new Response("slow down", {
      status: 429,
      headers: { "retry-after": "83283" },
    });

  it("fails at once instead of sleeping the queue", async () => {
    stubFetch(dailyQuota);
    const client = new QueuedHttpClient("https://api.test", {});
    const err = await client.get("/me/player/recently-played").catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(429);
    expect(err.retryAfterMs).toBe(83_283_000);
  });

  it("blocks every later request without sending it", async () => {
    const fetch = stubFetch(dailyQuota);
    const factory = new QueuedHttpClientFactory({
      baseURL: "https://api.test",
      headers: {},
    });
    await factory
      .createClient({})
      .get("/a")
      .catch(() => {});
    const err = await factory
      .createClient({})
      .get("/b", { priority: "high" })
      .catch((e) => e);
    expect(err.status).toBe(429);
    expect(err.retryAfterMs).toBeGreaterThan(83_000_000);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(factory.blockedForMs()).toBeGreaterThan(83_000_000);
  });

  it("still sends a request that ignores the block", async () => {
    let calls = 0;
    const fetch = stubFetch(() =>
      calls++ === 0 ? dailyQuota() : jsonResponse({ id: "u1" }),
    );
    const factory = new QueuedHttpClientFactory({
      baseURL: "https://api.test",
      headers: {},
    });
    await factory
      .createClient({})
      .get("/a")
      .catch(() => {});
    const res = await factory
      .createClient({})
      .get("/me", { priority: "high", ignoreBlock: true });
    expect(res.data).toEqual({ id: "u1" });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("QueuedHttpClientFactory sentWithin", () => {
  it("counts the requests sent by all its clients", async () => {
    stubFetch(() => jsonResponse({}));
    const factory = new QueuedHttpClientFactory({
      baseURL: "https://api.test",
      headers: {},
    });
    await factory.createClient({}).get("/a");
    await factory.createClient({}).get("/b");
    expect(factory.sentWithin(60_000)).toBe(2);
    expect(factory.blockedForMs()).toBe(0);
  });

  it("counts a budget's requests apart, token refreshes on the way included", async () => {
    stubFetch(() => jsonResponse({}));
    const factory = new QueuedHttpClientFactory({
      baseURL: "https://api.test",
      headers: {},
    });
    const client = factory.createClient({});
    await client.get("/me/player/recently-played");
    await requestBudget.run("import", async () => {
      await client.post("https://accounts.test/api/token");
      await client.get("/tracks/t1", { priority: "low" });
    });
    await client.get("/artists/a1/albums");
    expect(factory.sentWithin(60_000)).toBe(4);
    expect(factory.sentWithin(60_000, "import")).toBe(2);
  });
});

describe("QueuedHttpClientFactory block cause", () => {
  const quota = () =>
    new Response("slow down", {
      status: 429,
      headers: { "retry-after": "18000" },
    });

  it("records which request and job started a block", async () => {
    stubFetch(quota);
    const factory = new QueuedHttpClientFactory({
      baseURL: "https://api.test/v1",
      headers: {},
    });
    const onBlock = vi.fn();
    factory.onBlock(onBlock);
    await requestBudget.run("releases", () =>
      factory
        .createClient({})
        .get("/artists/0OdUWJ0sBjDrqHygGUXeCF/albums")
        .catch(() => {}),
    );
    expect(factory.blockCause()).toMatchObject({
      path: "/v1/artists/:id/albums",
      source: "releases",
      retryAfterMs: 18_000_000,
    });
    expect(onBlock).toHaveBeenCalledWith(
      factory.blockCause(),
      expect.any(Number),
    );
  });

  it("counts sent requests by job and by endpoint", async () => {
    stubFetch(() => jsonResponse({}));
    const factory = new QueuedHttpClientFactory({
      baseURL: "https://api.test/v1",
      headers: {},
    });
    const client = factory.createClient({});
    await requestBudget.run("poll", () =>
      client.get("/me/player/recently-played"),
    );
    await client.get("/me");
    await client.get("/me");
    expect(factory.sentBy(60_000, (r) => r.budget ?? "other")).toEqual({
      poll: 1,
      other: 2,
    });
    expect(factory.sentBy(60_000, (r) => r.path)).toEqual({
      "/v1/me/player/recently-played": 1,
      "/v1/me": 2,
    });
  });

  it("restores a saved block only while it lasts", () => {
    const factory = new QueuedHttpClientFactory({
      baseURL: "https://api.test",
      headers: {},
    });
    factory.restoreBlock(Date.now() - 1000, null);
    expect(factory.blockedForMs()).toBe(0);
    const cause = { at: 1, path: "/v1/me", source: "poll", retryAfterMs: 5 };
    factory.restoreBlock(Date.now() + 60_000, cause);
    expect(factory.blockedForMs()).toBeGreaterThan(59_000);
    expect(factory.blockCause()).toEqual(cause);
  });
});
