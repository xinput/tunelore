import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  decodeBraveSource,
  deezerPicture,
  findPoster,
  isConfident,
  posterCandidates,
  queries,
  runPosterJob,
} from "../../../src/tunelore/concerts/posters/search";
import type { ConcertEvent } from "../../../src/tunelore/concerts/types";
import {
  ConcertEventModel,
  ConcertPosterModel,
} from "../../../src/tunelore/models";
import { jsonResponse, stubFetch, useMemoryMongo } from "../helpers";
import { eventDoc } from "./fixtures";

useMemoryMongo();

const DEGOOG = "https://search.example";
const PROXY = (name: string) =>
  `/api/proxy/image?url=https%3A%2F%2Fimg.example%2F${name}.jpg&sig=abc`;
const DEEZER_PIC =
  "https://cdn-images.dzcdn.net/images/artist/f2bc249c/1000x1000-000000-80-0-0.jpg";
const EVENTIM_POSTER = "https://www.eventim.de/obj/mam/x_222x222.jpg";
const BRAVE =
  "https://imgs.search.brave.com/9Kf7/rs:fit:500:0:1:0/g:ce/" +
  "aHR0cHM6Ly91c2Vy/Y29udGVudC5vbmUv/d3Avd3d3LnBhcmFu/b3lkLW1hZ2F6aW4u/" +
  "ZGUvd3AtY29udGVu/dC91cGxvYWRzLzIw/MjYvMDUvb3VyLW1p/cmFnZS1mcmFjdHVy/" +
  "ZWQtbWluZHMtdG91/ci0yMDI3LXBhcmFu/b3lkLWpwZy53ZWJw";
const BRAVE_SOURCE =
  "https://usercontent.one/wp/www.paranoyd-magazin.de/wp-content/uploads/" +
  "2026/05/our-mirage-fractured-minds-tour-2027-paranoyd-jpg.webp";

function hit(title: string, name = "a", page = "https://blog.example/post") {
  return {
    title,
    url: page,
    imageUrl: PROXY(name),
    thumbnail: PROXY(`${name}-thumb`),
  };
}

function imported(o: Partial<ConcertEvent> = {}): ConcertEvent {
  return {
    ...(eventDoc("setlistfm:p_2023-11-21") as ConcertEvent),
    date: "2023-11-21",
    venueName: "Palladium",
    city: "Cologne",
    tourName: "BABYMETAL WORLD TOUR 2023",
    artists: [
      { name: "Wargasm", mbid: "", headliner: false },
      { name: "BABYMETAL", mbid: "", headliner: true },
    ],
    posterId: null,
    posterSourceUrl: "",
    posterSearchedAt: null,
    ...o,
  };
}

async function image(width: number, height: number): Promise<Response> {
  const body = await sharp({
    create: { width, height, channels: 3, background: "#000" },
  })
    .jpeg()
    .toBuffer();
  return new Response(new Uint8Array(body), {
    headers: { "content-type": "image/jpeg" },
  });
}

/** degoog answers `hits`, Deezer `artists`, image hosts a `w`×`h` jpeg. */
function web(hits: unknown[], artists: unknown[] = [], w = 600, h = 800) {
  return stubFetch((url) => {
    if (url.origin === DEGOOG && url.pathname === "/api/search") {
      return jsonResponse({ results: hits });
    }
    if (url.hostname === "api.deezer.com")
      return jsonResponse({ data: artists });
    return image(w, h);
  });
}

beforeEach(() => {
  vi.stubEnv("DEGOOG_URL", DEGOOG);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("poster candidates", () => {
  it("queries use the headliner, tour and city", () => {
    expect(queries(imported())).toEqual([
      '"BABYMETAL" BABYMETAL WORLD TOUR 2023 2023 poster',
      '"BABYMETAL" Cologne 2023 poster',
    ]);
  });

  it("queries a festival named by hand by its name", () => {
    expect(
      queries(
        imported({
          title: "Vainstream Rockfest 2023",
          originalTitle: "BABYMETAL - WORLD TOUR",
          isFestival: true,
        }),
      ),
    ).toEqual(['"Vainstream Rockfest 2023" poster']);
    expect(
      queries(
        imported({
          title: "Vainstream Rockfest",
          originalTitle: "BABYMETAL - WORLD TOUR",
          isFestival: true,
        }),
      ),
    ).toEqual(['"Vainstream Rockfest" 2023 poster']);
  });

  it("drops merch, shops and other acts", async () => {
    web([
      hit("BABYMETAL 2023 T-Shirt", "shirt"),
      hit("BABYMETAL 2023 poster", "shop", "https://www.etsy.com/x"),
      hit("Wargasm Cologne 2023", "other"),
      hit("BABYMETAL Palladium 2023 poster", "ok"),
    ]);
    const c = await posterCandidates(imported());
    expect(c.map((x) => x.imageUrl)).toEqual([DEGOOG + PROXY("ok")]);
    expect(c[0]!.thumbnail).toBe(DEGOOG + PROXY("ok-thumb"));
  });

  it("ranks specific hits first", async () => {
    web([
      hit("BABYMETAL poster", "vague"),
      hit("BABYMETAL WORLD TOUR 2023 Palladium", "best"),
    ]);
    const c = await posterCandidates(imported());
    expect(c.map((x) => x.imageUrl)).toEqual([
      DEGOOG + PROXY("best"),
      DEGOOG + PROXY("vague"),
    ]);
  });

  it("decodeBraveSource returns the real source url", () => {
    expect(decodeBraveSource(BRAVE)).toBe(BRAVE_SOURCE);
    expect(decodeBraveSource("https://img.example/x.jpg")).toBe("");
  });

  it("uses the thumbnail when degoog pairs it with another hit's image", async () => {
    const thumb = `/api/proxy/image?url=${encodeURIComponent(BRAVE)}&sig=t`;
    const joel =
      "https://www.prints4u.net/wp-content/uploads/2024/03/Billy-Joel-008.jpg";
    const wrong = {
      ...hit("BABYMETAL 2023 Cologne poster"),
      imageUrl: `/api/proxy/image?url=${encodeURIComponent(joel)}&sig=j`,
      thumbnail: thumb,
    };
    web([wrong]);
    expect((await posterCandidates(imported()))[0]!.imageUrl).toBe(
      DEGOOG + thumb,
    );
    const right = {
      ...hit("BABYMETAL 2023 Palladium poster", "ok"),
      imageUrl: `/api/proxy/image?url=${encodeURIComponent(BRAVE_SOURCE)}&sig=s`,
      thumbnail: thumb,
    };
    web([right]);
    const c = (await posterCandidates(imported()))[0]!;
    expect(c.imageUrl).toBe(DEGOOG + right.imageUrl);
    expect(c.thumbnail).toBe(DEGOOG + thumb);
  });

  it("skips image urls outside the allowlist", async () => {
    web([
      {
        ...hit("BABYMETAL 2023 Palladium poster"),
        imageUrl: "https://evil.example/x.jpg",
      },
    ]);
    expect(await posterCandidates(imported())).toEqual([]);
  });

  it("search is off without DEGOOG_URL", async () => {
    vi.stubEnv("DEGOOG_URL", "");
    const f = web([hit("BABYMETAL 2023 Palladium poster")]);
    expect(await posterCandidates(imported())).toEqual([]);
    expect(f).not.toHaveBeenCalled();
  });

  it("isConfident needs the year and the tour, venue or city", () => {
    const e = imported();
    expect(isConfident(e, "BABYMETAL 2023 Palladium")).toBe(true);
    expect(isConfident(e, "BABYMETAL Palladium")).toBe(false);
    expect(isConfident(e, "BABYMETAL 2023")).toBe(false);
  });
});

describe("deezerPicture", () => {
  it("takes the exact name with most fans", async () => {
    web(
      [],
      [
        { name: "BABYMETAL", nb_fan: 10, picture_xl: "https://x/1" },
        { name: "Babymetal", nb_fan: 500, picture_xl: DEEZER_PIC },
        { name: "BABYMETAL Tribute", nb_fan: 9000, picture_xl: "https://x/3" },
      ],
    );
    expect(await deezerPicture("BABYMETAL")).toBe(DEEZER_PIC);
  });

  it("ignores no match and the empty placeholder", async () => {
    web([], [{ name: "Other", nb_fan: 1, picture_xl: DEEZER_PIC }]);
    expect(await deezerPicture("BABYMETAL")).toBe("");
    web(
      [],
      [
        {
          name: "BABYMETAL",
          nb_fan: 1,
          picture_xl:
            "https://e-cdns-images.dzcdn.net/images/artist//1000x1000.jpg",
        },
      ],
    );
    expect(await deezerPicture("BABYMETAL")).toBe("");
  });
});

describe("findPoster", () => {
  it("stores a confident portrait hit", async () => {
    await ConcertEventModel.create(imported());
    web([hit("BABYMETAL 2023 Palladium poster", "ok")]);
    expect(await findPoster(imported(), new Date())).toBe("degoog");
    const e = (await ConcertEventModel.findOne({
      key: imported().key,
    }).lean())!;
    expect(e.posterId).not.toBeNull();
    expect(e.posterSearchedAt).not.toBeNull();
  });

  it("a festival named by hand takes its poster, never an act's picture", async () => {
    const festival = imported({
      title: "Vainstream Rockfest 2023",
      originalTitle: "BABYMETAL - WORLD TOUR",
      isFestival: true,
    });
    await ConcertEventModel.create(festival);
    web(
      [hit("Vainstream Rockfest 2023 Line-up Poster", "ok")],
      [{ name: "BABYMETAL", nb_fan: 1, picture_xl: DEEZER_PIC }],
    );
    expect(await findPoster(festival, new Date())).toBe("degoog");
    web([], [{ name: "BABYMETAL", nb_fan: 1, picture_xl: DEEZER_PIC }]);
    expect(await findPoster(festival, new Date())).toBe("none");
  });

  it("a landscape hit falls back to the artist picture", async () => {
    await ConcertEventModel.create(imported());
    const f = stubFetch((url) => {
      if (url.pathname === "/api/search") {
        return jsonResponse({
          results: [hit("BABYMETAL 2023 Palladium poster", "ok")],
        });
      }
      if (url.hostname === "api.deezer.com") {
        return jsonResponse({
          data: [{ name: "BABYMETAL", nb_fan: 1, picture_xl: DEEZER_PIC }],
        });
      }
      return url.hostname === "cdn-images.dzcdn.net"
        ? image(500, 500)
        : image(1200, 600);
    });
    expect(await findPoster(imported(), new Date())).toBe("deezer");
    expect(f).toHaveBeenCalled();
  });

  it("a vague hit is not auto-picked", async () => {
    await ConcertEventModel.create(imported());
    web([hit("BABYMETAL poster", "vague")], []);
    expect(await findPoster(imported(), new Date())).toBe("none");
  });

  it("tries the Eventim image first", async () => {
    await ConcertEventModel.create(
      imported({ posterSourceUrl: EVENTIM_POSTER }),
    );
    const f = web([]);
    expect(
      await findPoster(
        imported({ posterSourceUrl: EVENTIM_POSTER }),
        new Date(),
      ),
    ).toBe("eventim");
    expect(f.mock.calls.map((c) => new URL(c[0] as string).hostname)).toEqual([
      "www.eventim.de",
    ]);
  });

  it("Eventim image still works without DEGOOG_URL", async () => {
    vi.stubEnv("DEGOOG_URL", "");
    await ConcertEventModel.create(
      imported({ posterSourceUrl: EVENTIM_POSTER }),
    );
    web([]);
    expect(
      await findPoster(
        imported({ posterSourceUrl: EVENTIM_POSTER }),
        new Date(),
      ),
    ).toBe("eventim");
  });
});

describe("runPosterJob", () => {
  it("searches again after an outage, but not after an empty result", async () => {
    await ConcertEventModel.create(imported());
    const searchedAt = async () =>
      (await ConcertEventModel.findOne({ key: imported().key }).lean())!
        .posterSearchedAt;
    stubFetch((url) =>
      url.hostname === "api.deezer.com"
        ? jsonResponse({ data: [] })
        : new Response("", { status: 502 }),
    );
    await runPosterJob(40, new Date());
    expect(await searchedAt()).toBeNull();
    stubFetch((url) =>
      url.hostname === "api.deezer.com"
        ? new Response("", { status: 503 })
        : jsonResponse({ results: [] }),
    );
    await runPosterJob(40, new Date());
    expect(await searchedAt()).toBeNull();
    web([], []);
    await runPosterJob(40, new Date());
    expect(await searchedAt()).not.toBeNull();
  });

  it("does not search an event twice", async () => {
    await ConcertEventModel.create(imported({ posterSearchedAt: new Date() }));
    const f = web([hit("BABYMETAL 2023 Palladium poster", "ok")]);
    expect(await runPosterJob(40, new Date())).toEqual({
      repaired: 0,
      found: 0,
    });
    expect(f).not.toHaveBeenCalled();
  });

  it("repairs a missing poster doc first", async () => {
    const lost = await ConcertPosterModel.create({
      data: Buffer.from("x"),
      width: 1,
      height: 1,
    });
    await ConcertEventModel.create(
      imported({
        posterId: lost._id,
        posterSourceUrl: EVENTIM_POSTER,
        posterSearchedAt: new Date(),
      }),
    );
    await ConcertPosterModel.deleteMany({});
    web([]);
    expect(await runPosterJob(40, new Date())).toEqual({
      repaired: 1,
      found: 0,
    });
    const e = (await ConcertEventModel.findOne({
      key: imported().key,
    }).lean())!;
    expect(await ConcertPosterModel.exists({ _id: e.posterId })).toBeTruthy();
  });

  it("sends a lost non-Eventim poster back to the search", async () => {
    const lost = await ConcertPosterModel.create({
      data: Buffer.from("x"),
      width: 1,
      height: 1,
    });
    await ConcertEventModel.create(
      imported({ posterId: lost._id, posterSearchedAt: new Date() }),
    );
    await ConcertPosterModel.deleteMany({});
    web([hit("BABYMETAL 2023 Palladium poster", "ok")]);
    expect(await runPosterJob(40, new Date())).toEqual({
      repaired: 1,
      found: 1,
    });
  });

  it("limits the searches per run", async () => {
    for (const k of ["a", "b", "c"]) {
      await ConcertEventModel.create(
        imported({ key: `setlistfm:${k}_2023-11-21` }),
      );
    }
    web([], []);
    await runPosterJob(2, new Date());
    expect(
      await ConcertEventModel.countDocuments({ posterSearchedAt: null }),
    ).toBe(1);
  });
});
