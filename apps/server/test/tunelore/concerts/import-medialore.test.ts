import { strToU8, zipSync } from "fflate";
import { Types } from "mongoose";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

import {
  importMedialoreZip,
  MedialoreImportError,
} from "../../../src/tunelore/concerts/importMedialore";
import {
  ConcertEventModel,
  ConcertModel,
  ConcertPosterModel,
} from "../../../src/tunelore/models";
import { useMemoryMongo } from "../helpers";

useMemoryMongo();

let POSTER: Uint8Array;

async function poster(): Promise<Uint8Array> {
  POSTER ??= new Uint8Array(
    await sharp({
      create: { width: 20, height: 30, channels: 3, background: "#fff" },
    })
      .webp()
      .toBuffer(),
  );
  return POSTER;
}

/** One concert as Medialore's export writes it. */
function concert(
  source: "eventim" | "setlistfm",
  mediaId: string,
  statuses: string[],
  o: { poster?: string | null; event?: Record<string, unknown> } = {},
) {
  return {
    item: { media_id: mediaId, source, title: `Show ${mediaId}` },
    entries: statuses.map((status, i) => ({
      status,
      score: status === "Completed" ? 8.5 : null,
      notes: i === 0 ? "great" : "",
      start_date:
        status === "Completed" ? `2024-07-3${i}T20:00:00+02:00` : null,
      end_date: status === "Completed" ? `2024-07-3${i}T23:00:00+02:00` : null,
      created_at: "2024-08-01T10:00:00+00:00",
    })),
    event: {
      date: "2024-07-31",
      time: "19:30:00",
      end_date: null,
      is_festival: false,
      hidden_venues: ["h1"],
      venue_name: "Veltins-Arena",
      city: "Gelsenkirchen",
      country: "DE",
      lat: 51.5,
      lon: 7.1,
      setlistfm_venue_id: "4bd78fbe",
      artists: [{ name: "Rammstein", mbid: "m", headliner: true }],
      tour_name: "Stadium Tour",
      ticket_url: "",
      poster_source_url: "",
      poster_searched_at: "2024-08-01T04:30:00+00:00",
      eventim_listed: true,
      info: "",
      setlists: {
        Rammstein: {
          setlist_id: "s",
          last_updated: "2024-08-01T10:00:00.000+0000",
          sets: [],
        },
      },
      setlists_checked_at: "2024-08-01T04:00:00+00:00",
      setlists_last_updated: "2024-08-01T10:00:00+00:00",
      ...o.event,
    },
    poster: o.poster === undefined ? null : o.poster,
  };
}

async function zip(
  concerts: unknown[],
  o: {
    format?: string;
    version?: number;
    posters?: string[];
    raw?: Record<string, Uint8Array>;
  } = {},
): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {
    "manifest.json": strToU8(
      JSON.stringify({
        format: o.format ?? "medialore-concerts",
        version: o.version ?? 1,
        exportedAt: "2026-11-01T10:00:00+00:00",
        medialoreVersion: "2.0.31",
        concerts,
      }),
    ),
    ...o.raw,
  };
  for (const p of o.posters ?? []) files[p] = await poster();
  return zipSync(files);
}

describe("importMedialoreZip", () => {
  it("imports entries, events and posters", async () => {
    const u = new Types.ObjectId();
    const s = await importMedialoreZip(
      u,
      await zip(
        [
          concert("eventim", "123", ["Completed"], {
            poster: "posters/123.webp",
          }),
        ],
        { posters: ["posters/123.webp"] },
      ),
    );
    expect(s).toMatchObject({
      imported: 1,
      updated: 0,
      skipped: 0,
      posters: 1,
      entriesByStatus: { planning: 0, completed: 1, dropped: 0 },
      warnings: [],
    });
    const e = (await ConcertEventModel.findOne({ key: "eventim:123" }).lean())!;
    expect(e).toMatchObject({
      title: "Show 123",
      source: "eventim",
      sourceId: "123",
      time: "19:30",
      hiddenVenues: ["h1"],
      venueName: "Veltins-Arena",
      setlistfmVenueId: "4bd78fbe",
      tourName: "Stadium Tour",
    });
    expect(e.setlistsLastUpdated?.toISOString()).toBe(
      "2024-08-01T10:00:00.000Z",
    );
    expect(e.posterId).not.toBeNull();
    const entry = (await ConcertModel.findOne({ userId: u }).lean())!;
    expect(entry).toMatchObject({
      status: "completed",
      score: 8.5,
      notes: "great",
    });
    expect(entry.startDate?.toISOString()).toBe("2024-07-30T18:00:00.000Z");
    expect(entry.createdAt.toISOString()).toBe("2024-08-01T10:00:00.000Z");
    const p = (await ConcertPosterModel.findById(e.posterId).lean())!;
    expect([p.width, p.height]).toEqual([20, 30]);
  });

  it("second run changes nothing", async () => {
    const u = new Types.ObjectId();
    const file = await zip(
      [
        concert("setlistfm", "4bd78fbe_2024-07-31", ["Completed", "Planning"], {
          poster: "posters/a.webp",
        }),
      ],
      { posters: ["posters/a.webp"] },
    );
    await importMedialoreZip(u, file);
    const again = await importMedialoreZip(u, file);
    expect(again).toMatchObject({
      imported: 0,
      updated: 0,
      skipped: 0,
      posters: 0,
    });
    expect(again.entriesByStatus).toEqual({
      planning: 1,
      completed: 1,
      dropped: 0,
    });
    expect(await ConcertModel.countDocuments()).toBe(2);
    expect(await ConcertPosterModel.countDocuments()).toBe(1);
  });

  it("keeps stored setlists when they are newer", async () => {
    await ConcertEventModel.create({
      key: "eventim:1",
      source: "eventim",
      sourceId: "1",
      title: "x",
      date: "2024-07-31",
      setlists: { Rammstein: { setlist_id: "new" } },
      setlistsLastUpdated: new Date("2024-09-01T00:00:00Z"),
    });
    await importMedialoreZip(
      new Types.ObjectId(),
      await zip([concert("eventim", "1", ["Completed"])]),
    );
    const e = (await ConcertEventModel.findOne({ key: "eventim:1" }).lean())!;
    expect((e.setlists as any).Rammstein.setlist_id).toBe("new");
    expect(e.title).toBe("Show 1");
  });

  it("maps unknown status to planning", async () => {
    const s = await importMedialoreZip(
      new Types.ObjectId(),
      await zip([concert("eventim", "1", ["In progress", "Dropped"])]),
    );
    expect(s.entriesByStatus).toEqual({
      planning: 1,
      completed: 0,
      dropped: 1,
    });
  });

  it("missing poster file is a warning, entry still imported", async () => {
    const s = await importMedialoreZip(
      new Types.ObjectId(),
      await zip([
        concert("eventim", "1", ["Completed"], { poster: "posters/gone.webp" }),
      ]),
    );
    expect(s.imported).toBe(1);
    expect(s.posters).toBe(0);
    expect(s.warnings).toEqual([expect.stringMatching(/poster/)]);
  });

  it("empty setlists object imports fine", async () => {
    const s = await importMedialoreZip(
      new Types.ObjectId(),
      await zip([
        concert("eventim", "1", ["Planning"], {
          event: { setlists: {}, setlists_last_updated: null },
        }),
      ]),
    );
    expect(s.imported).toBe(1);
  });

  it("rejects a wrong format, version or a file that is no zip", async () => {
    const u = new Types.ObjectId();
    await expect(
      importMedialoreZip(u, await zip([], { format: "x" })),
    ).rejects.toThrow(MedialoreImportError);
    await expect(
      importMedialoreZip(u, await zip([], { version: 2 })),
    ).rejects.toThrow(MedialoreImportError);
    await expect(importMedialoreZip(u, strToU8("not a zip"))).rejects.toThrow(
      MedialoreImportError,
    );
    await expect(
      importMedialoreZip(u, zipSync({ "x.txt": strToU8("x") })),
    ).rejects.toThrow(/manifest/);
  });

  it("one broken concert does not stop the rest", async () => {
    const broken = concert("eventim", "2", ["Completed"]);
    delete (broken.event as Record<string, unknown>).date;
    const s = await importMedialoreZip(
      new Types.ObjectId(),
      await zip([
        broken,
        concert("eventim", "3", ["Completed"]),
        { item: null },
      ]),
    );
    expect(s).toMatchObject({ imported: 1, skipped: 2 });
    expect(s.warnings).toHaveLength(2);
  });

  it("ignores a poster path outside posters/", async () => {
    const s = await importMedialoreZip(
      new Types.ObjectId(),
      await zip([
        concert("eventim", "1", ["Completed"], { poster: "manifest.json" }),
      ]),
    );
    expect(s.posters).toBe(0);
  });

  it("does not read posters the manifest does not reference", async () => {
    const s = await importMedialoreZip(
      new Types.ObjectId(),
      await zip([concert("eventim", "1", ["Completed"])], {
        posters: ["posters/a.webp", "posters/b.webp"],
      }),
    );
    expect(s.posters).toBe(0);
    expect(await ConcertPosterModel.countDocuments()).toBe(0);
  });

  it("rejects referenced posters over the total size limit", async () => {
    const file = await zip(
      [
        concert("eventim", "1", ["Completed"], { poster: "posters/a.webp" }),
        concert("eventim", "2", ["Completed"], { poster: "posters/b.webp" }),
      ],
      { posters: ["posters/a.webp", "posters/b.webp"] },
    );
    const one = (await poster()).length;
    await expect(
      importMedialoreZip(new Types.ObjectId(), file, {
        maxTotalBytes: one + 1,
      }),
    ).rejects.toThrow(/too large/);
  });

  it("rejects a concert without entries", async () => {
    const s = await importMedialoreZip(
      new Types.ObjectId(),
      await zip([concert("eventim", "1", [])]),
    );
    expect(s).toMatchObject({ imported: 0, skipped: 1 });
    expect(await ConcertEventModel.countDocuments()).toBe(0);
  });

  it("does not change an event another user tracks", async () => {
    const other = new Types.ObjectId();
    await ConcertEventModel.create({
      key: "eventim:1",
      source: "eventim",
      sourceId: "1",
      title: "Original",
      date: "2024-07-31",
      hiddenVenues: ["keep"],
      ticketUrl: "https://www.eventim.de/a",
    });
    await ConcertModel.create({
      userId: other,
      eventKey: "eventim:1",
      status: "planning",
    });
    const s = await importMedialoreZip(
      new Types.ObjectId(),
      await zip([concert("eventim", "1", ["Completed"])]),
    );
    expect(s.imported).toBe(1);
    const e = (await ConcertEventModel.findOne({ key: "eventim:1" }).lean())!;
    expect(e.title).toBe("Original");
    expect(e.hiddenVenues).toEqual(["keep"]);
  });

  it("drops ticket and poster urls that are not https", async () => {
    await importMedialoreZip(
      new Types.ObjectId(),
      await zip([
        concert("eventim", "1", ["Completed"], {
          event: {
            ticket_url: "javascript:alert(1)",
            poster_source_url: "http://x/y.jpg",
          },
        }),
      ]),
    );
    const e = (await ConcertEventModel.findOne({ key: "eventim:1" }).lean())!;
    expect(e.ticketUrl).toBe("");
    expect(e.posterSourceUrl).toBe("");
  });

  it("sends an event without a poster back to the poster search", async () => {
    await importMedialoreZip(
      new Types.ObjectId(),
      await zip([concert("eventim", "1", ["Completed"])]),
    );
    const e = (await ConcertEventModel.findOne({ key: "eventim:1" }).lean())!;
    expect(e.posterId).toBeNull();
    expect(e.posterSearchedAt).toBeNull();
  });
});
