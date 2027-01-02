import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { vi } from "vitest";

import {
  downloadPoster,
  isAllowedPosterUrl,
  MAX_UPLOAD_BYTES,
  PosterError,
  readPoster,
  savePoster,
  storePosterFromUrl,
  toWebp,
} from "../../../src/tunelore/concerts/posters/store";
import {
  ConcertEventModel,
  ConcertPosterModel,
} from "../../../src/tunelore/models";
import { stubFetch, useMemoryMongo } from "../helpers";
import { eventDoc } from "./fixtures";

useMemoryMongo();

const EVENTIM_IMG = "https://www.eventim.de/obj/mam/eventim/korn.jpg";

async function jpeg(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: "#123456" },
  })
    .jpeg()
    .toBuffer();
}

function imageResponse(body: Buffer, type = "image/jpeg"): Response {
  return new Response(new Uint8Array(body), {
    status: 200,
    headers: { "content-type": type },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("toWebp", () => {
  it("scales a 3000x2000 jpeg to 1200x800 webp", async () => {
    const r = await toWebp(await jpeg(3000, 2000));
    expect([r.width, r.height]).toEqual([1200, 800]);
    expect((await sharp(r.data).metadata()).format).toBe("webp");
  });

  it("does not enlarge a small image", async () => {
    const r = await toWebp(await jpeg(222, 222));
    expect([r.width, r.height]).toEqual([222, 222]);
  });

  it("rejects bytes that are not an image", async () => {
    await expect(toWebp(Buffer.from("<html>"))).rejects.toBeInstanceOf(
      PosterError,
    );
  });
});

describe("isAllowedPosterUrl", () => {
  it.each([
    [EVENTIM_IMG, true],
    ["https://www.eventim.de/obj/media/x.jpg", true],
    ["http://www.eventim.de/obj/mam/x.jpg", false],
    ["https://www.eventim.de/other/x.jpg", false],
    ["https://cdn-images.dzcdn.net/images/artist/abc/1000x1000.jpg", true],
    ["https://e-cdns-images.dzcdn.net/images/artist/abc/1000x1000.jpg", true],
    ["https://cdn-images.dzcdn.net/images/cover/abc.jpg", false],
    [
      "https://search.example/api/proxy/image?url=https%3A%2F%2Fimg.example%2Fp.jpg&sig=s",
      true,
    ],
    ["https://search.example/api/proxy/image?url=x", false],
    ["https://search.example/api/proxy/image", false],
    [
      "https://search.example/api/proxy/image?url=http%3A%2F%2Fimg.example%2Fp.jpg",
      false,
    ],
    [
      "https://search.example/api/proxy/image?url=https%3A%2F%2F127.0.0.1%2F",
      false,
    ],
    [
      "https://search.example/api/proxy/image?url=https%3A%2F%2F10.0.0.5%2Fa.jpg",
      false,
    ],
    [
      "https://search.example/api/proxy/image?url=https%3A%2F%2F%5B%3A%3A1%5D%2F",
      false,
    ],
    [
      "https://search.example/api/proxy/image?url=https%3A%2F%2Fmongo%2F",
      false,
    ],
    [
      "https://search.example/api/proxy/image?url=https%3A%2F%2Fnas.local%2Fa.jpg",
      false,
    ],
    [
      "https://search.example/api/proxy/image?url=https%3A%2F%2Fimg.example%3A8080%2Fa.jpg",
      false,
    ],
    [
      "https://search.example/api/proxy/image?url=https%3A%2F%2Fsearch.example%2Fadmin",
      false,
    ],
    [
      "https://search.example/api/proxy/image?url=https%3A%2F%2Fimg.example%2Fa.jpg&url=https%3A%2F%2Fmongo%2F",
      false,
    ],
    ["https://search.example/api/search?q=x", false],
    ["https://evil.example/api/proxy/image?url=x", false],
    ["https://imgs.search.brave.com/x", false],
  ])("%s -> %s", (url, ok) => {
    expect(isAllowedPosterUrl(url, "https://search.example")).toBe(ok);
  });

  it("allows no proxy without a degoog url", () => {
    expect(
      isAllowedPosterUrl("https://search.example/api/proxy/image?url=x"),
    ).toBe(false);
  });
});

describe("downloadPoster", () => {
  it("rejects a non-allowlisted host without fetching", async () => {
    const f = stubFetch(async () => imageResponse(await jpeg(10, 10)));
    await expect(
      downloadPoster("https://evil.example/x.jpg"),
    ).rejects.toBeInstanceOf(PosterError);
    expect(f).not.toHaveBeenCalled();
  });

  it("rejects text/html responses", async () => {
    stubFetch(
      () =>
        new Response("<html>", { headers: { "content-type": "text/html" } }),
    );
    await expect(downloadPoster(EVENTIM_IMG)).rejects.toThrow(/not an image/);
  });

  it("does not follow redirects", async () => {
    const f = stubFetch(async () => imageResponse(await jpeg(10, 10)));
    await downloadPoster(EVENTIM_IMG);
    expect((f.mock.calls[0]![1] as RequestInit).redirect).toBe("manual");
  });

  it("rejects a body over the size limit", async () => {
    stubFetch(
      () =>
        new Response(new Uint8Array(MAX_UPLOAD_BYTES + 1), {
          headers: { "content-type": "image/jpeg" },
        }),
    );
    await expect(downloadPoster(EVENTIM_IMG)).rejects.toThrow(/larger/);
  });
});

describe("savePoster", () => {
  it("stores a new poster under a new id and removes the old one", async () => {
    await ConcertEventModel.create(eventDoc("eventim:1"));
    const webp = await toWebp(await jpeg(100, 150));
    await savePoster("eventim:1", webp, EVENTIM_IMG);
    const first = (await ConcertEventModel.findOne({
      key: "eventim:1",
    }).lean())!;
    await savePoster("eventim:1", webp, "https://www.eventim.de/obj/mam/2.jpg");
    const second = (await ConcertEventModel.findOne({
      key: "eventim:1",
    }).lean())!;
    expect(String(second.posterId)).not.toBe(String(first.posterId));
    expect(second.posterSourceUrl).toBe("https://www.eventim.de/obj/mam/2.jpg");
    expect(await ConcertPosterModel.countDocuments()).toBe(1);
    expect((await readPoster(String(second.posterId)))?.width).toBe(100);
    expect(await readPoster("not-an-id")).toBeNull();
  });
});

describe("storePosterFromUrl", () => {
  it("downloads, converts and stores the poster", async () => {
    await ConcertEventModel.create(eventDoc("eventim:1"));
    stubFetch(async () => imageResponse(await jpeg(300, 400)));
    expect(await storePosterFromUrl("eventim:1", EVENTIM_IMG)).toBe(true);
    const e = (await ConcertEventModel.findOne({ key: "eventim:1" }).lean())!;
    expect(e.posterId).not.toBeNull();
  });

  it("returns false instead of throwing on a bad download", async () => {
    await ConcertEventModel.create(eventDoc("eventim:1"));
    stubFetch(() => new Response("", { status: 500 }));
    expect(await storePosterFromUrl("eventim:1", EVENTIM_IMG)).toBe(false);
  });

  it("an automatic save does not replace a poster picked meanwhile", async () => {
    await ConcertEventModel.create(eventDoc("eventim:1"));
    stubFetch(async () => {
      await savePoster("eventim:1", await toWebp(await jpeg(100, 100)), "");
      return imageResponse(await jpeg(300, 400));
    });
    await storePosterFromUrl("eventim:1", EVENTIM_IMG, { replaces: null });
    const e = (await ConcertEventModel.findOne({ key: "eventim:1" }).lean())!;
    expect((await readPoster(String(e.posterId)))?.width).toBe(100);
    expect(await ConcertPosterModel.countDocuments()).toBe(1);
  });

  it("lets accept() reject an image by shape", async () => {
    await ConcertEventModel.create(eventDoc("eventim:1"));
    stubFetch(async () => imageResponse(await jpeg(400, 200)));
    expect(
      await storePosterFromUrl("eventim:1", EVENTIM_IMG, {
        accept: (w, h) => h >= w * 0.95,
      }),
    ).toBe(false);
    expect(await ConcertPosterModel.countDocuments()).toBe(0);
  });
});
