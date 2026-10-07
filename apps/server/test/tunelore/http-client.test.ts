import { afterEach, describe, expect, it, vi } from "vitest";

import { QueuedHttpClient } from "../../src/tools/apis/queueHttpClient";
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
