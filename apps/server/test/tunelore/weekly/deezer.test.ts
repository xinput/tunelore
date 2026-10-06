import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createDeezerClient,
  DeezerError,
} from "../../../src/tunelore/weekly/deezer";
import { jsonResponse, stubFetch } from "../helpers";

afterEach(() => {
  vi.unstubAllGlobals();
});

const noSleep = { sleep: async () => {} };

describe("createDeezerClient", () => {
  it("searchArtist picks the result whose name matches", async () => {
    const fetch = stubFetch(() =>
      jsonResponse({
        data: [
          { id: 429675, name: "Architects UK Tribute" },
          { id: 159126, name: "Architects" },
        ],
      }),
    );
    const client = createDeezerClient(noSleep);
    expect(await client.searchArtist("Architects")).toEqual({
      id: 159126,
      name: "Architects",
    });
    const url = new URL(String(fetch.mock.calls[0]![0]));
    expect(url.origin + url.pathname).toBe(
      "https://api.deezer.com/search/artist",
    );
    expect(url.searchParams.get("q")).toBe("Architects");
    expect(url.searchParams.get("limit")).toBe("5");
  });

  it("searchArtist returns null when no result matches", async () => {
    stubFetch(() => jsonResponse({ data: [{ id: 1, name: "Architect" }] }));
    const client = createDeezerClient(noSleep);
    expect(await client.searchArtist("Architects")).toBeNull();
  });

  it("parses related artists and top tracks", async () => {
    const fetch = stubFetch((url) =>
      url.pathname.endsWith("/related")
        ? jsonResponse({ data: [{ id: 2, name: "While She Sleeps" }] })
        : jsonResponse({
            data: [
              { title: "Machine", artist: { id: 159126, name: "Architects" } },
            ],
          }),
    );
    const client = createDeezerClient(noSleep);
    expect(await client.related(159126)).toEqual([
      { id: 2, name: "While She Sleeps" },
    ]);
    expect(await client.topTracks(159126)).toEqual([
      { title: "Machine", artist: "Architects" },
    ]);
    const urls = fetch.mock.calls.map((c) => new URL(String(c[0])));
    expect(urls[0]!.pathname).toBe("/artist/159126/related");
    expect(urls[0]!.searchParams.get("limit")).toBe("20");
    expect(urls[1]!.pathname).toBe("/artist/159126/top");
    expect(urls[1]!.searchParams.get("limit")).toBe("10");
  });

  it("treats error code 800 (no data) as an empty result", async () => {
    stubFetch(() =>
      jsonResponse({
        error: { type: "DataException", message: "no data", code: 800 },
      }),
    );
    const client = createDeezerClient(noSleep);
    expect(await client.related(1)).toEqual([]);
    expect(await client.searchArtist("Nobody")).toBeNull();
  });

  it("throws DeezerError on other error bodies", async () => {
    stubFetch(() =>
      jsonResponse({ error: { code: 4, message: "Quota limit exceeded" } }),
    );
    const client = createDeezerClient(noSleep);
    const err = await client.related(1).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DeezerError);
    expect((err as DeezerError).code).toBe(4);
  });

  it("throws DeezerError on a non-2xx response", async () => {
    stubFetch(() => new Response("down", { status: 500 }));
    const client = createDeezerClient(noSleep);
    await expect(client.topTracks(1)).rejects.toBeInstanceOf(DeezerError);
  });

  it("waits gapMs between requests and passes an abort signal", async () => {
    const fetch = stubFetch(() => jsonResponse({ data: [] }));
    const sleep = vi.fn(async () => {});
    const client = createDeezerClient({ sleep });
    await client.related(1);
    expect(sleep).not.toHaveBeenCalled();
    await client.related(2);
    expect(sleep).toHaveBeenCalledWith(120);
    expect(fetch.mock.calls[0]![1]?.signal).toBeInstanceOf(AbortSignal);
  });
});
