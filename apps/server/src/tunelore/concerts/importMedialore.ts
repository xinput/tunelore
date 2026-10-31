/**
 * Import the concert zip Medialore exports ("Export concerts for Tunelore").
 * Runs again without duplicates: events are keyed by `<source>:<media_id>`,
 * entries by user, event and start date.
 */
import { strFromU8, unzipSync } from "fflate";
import type { Types } from "mongoose";
import sharp from "sharp";
import { z } from "zod";

import { logger } from "../../tools/logger";
import { ConcertEventModel, ConcertModel, ConcertPosterModel } from "../models";
import type { ConcertStatus, Setlists } from "./types";

const FORMAT = "medialore-concerts";
const VERSION = 1;
/** Posters and the manifest are small; anything bigger is not a Medialore export. */
const MAX_FILE_BYTES = 20 * 1024 * 1024;

export class MedialoreImportError extends Error {
  override name = "MedialoreImportError";
}

export type ImportSummary = {
  imported: number;
  updated: number;
  skipped: number;
  entriesByStatus: Record<ConcertStatus, number>;
  posters: number;
  warnings: string[];
};

const STATUS: Record<string, ConcertStatus> = {
  Planning: "planning",
  Completed: "completed",
  Dropped: "dropped",
};

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const instant = z
  .string()
  .nullable()
  .optional()
  .transform((v) => (v ? new Date(v) : null))
  .refine((d) => d === null || !Number.isNaN(d.getTime()), "invalid date");

const concertSchema = z.object({
  item: z.object({
    media_id: z.string().min(1),
    source: z.enum(["eventim", "setlistfm"]),
    title: z.string().min(1),
  }),
  entries: z.array(
    z.object({
      status: z.string(),
      score: z.number().min(0).max(10).nullable().optional(),
      notes: z.string().nullable().optional(),
      start_date: instant,
      end_date: instant,
      created_at: instant,
    }),
  ),
  event: z.object({
    date: isoDate,
    time: z
      .string()
      .regex(/^\d{2}:\d{2}/)
      .nullable()
      .optional(),
    end_date: isoDate.nullable().optional(),
    is_festival: z.boolean().optional(),
    hidden_venues: z.array(z.string()).optional(),
    venue_name: z.string().optional(),
    city: z.string().optional(),
    country: z.string().optional(),
    lat: z.number().nullable().optional(),
    lon: z.number().nullable().optional(),
    setlistfm_venue_id: z.string().optional(),
    artists: z
      .array(
        z.object({
          name: z.string(),
          mbid: z.string().optional(),
          headliner: z.boolean().optional(),
        }),
      )
      .optional(),
    tour_name: z.string().optional(),
    ticket_url: z.string().optional(),
    poster_source_url: z.string().optional(),
    poster_searched_at: instant,
    eventim_listed: z.boolean().optional(),
    info: z.string().optional(),
    setlists: z.record(z.string(), z.unknown()).optional(),
    setlists_checked_at: instant,
    setlists_last_updated: instant,
  }),
  poster: z.string().nullable().optional(),
});

type Concert = z.infer<typeof concertSchema>;

function readZip(zip: Uint8Array): Record<string, Uint8Array> {
  try {
    return unzipSync(zip, {
      filter: (f) =>
        f.originalSize <= MAX_FILE_BYTES &&
        (f.name === "manifest.json" || /^posters\/[^/]+\.webp$/.test(f.name)),
    });
  } catch {
    throw new MedialoreImportError("The file is not a zip.");
  }
}

function readManifest(files: Record<string, Uint8Array>): unknown[] {
  const raw = files["manifest.json"];
  if (!raw) throw new MedialoreImportError("The zip has no manifest.json.");
  let manifest: any;
  try {
    manifest = JSON.parse(strFromU8(raw));
  } catch {
    throw new MedialoreImportError("manifest.json is not valid JSON.");
  }
  if (manifest?.format !== FORMAT) {
    throw new MedialoreImportError("This is not a Medialore concert export.");
  }
  if (manifest.version !== VERSION) {
    throw new MedialoreImportError(
      `Unsupported export version ${manifest.version}.`,
    );
  }
  if (!Array.isArray(manifest.concerts)) {
    throw new MedialoreImportError("manifest.json has no concerts list.");
  }
  return manifest.concerts;
}

function eventFields(c: Concert) {
  const e = c.event;
  return {
    source: c.item.source,
    sourceId: c.item.media_id,
    title: c.item.title,
    date: e.date,
    endDate: e.end_date ?? null,
    time: e.time ? e.time.slice(0, 5) : null,
    isFestival: e.is_festival ?? false,
    hiddenVenues: e.hidden_venues ?? [],
    venueName: e.venue_name ?? "",
    city: e.city ?? "",
    country: e.country ?? "",
    lat: e.lat ?? null,
    lon: e.lon ?? null,
    setlistfmVenueId: e.setlistfm_venue_id ?? "",
    artists: (e.artists ?? []).map((a) => ({
      name: a.name,
      mbid: a.mbid ?? "",
      headliner: a.headliner ?? false,
    })),
    tourName: e.tour_name ?? "",
    ticketUrl: e.ticket_url ?? "",
    posterSourceUrl: e.poster_source_url ?? "",
    posterSearchedAt: e.poster_searched_at,
    eventimListed: e.eventim_listed ?? true,
    info: e.info ?? "",
    setlistsCheckedAt: e.setlists_checked_at,
  };
}

/** Stores one concert; true when anything new was inserted, "updated" when only changed. */
async function importConcert(
  userId: Types.ObjectId,
  c: Concert,
  files: Record<string, Uint8Array>,
  summary: ImportSummary,
): Promise<"imported" | "updated" | "unchanged"> {
  const key = `${c.item.source}:${c.item.media_id}`;
  const stored = await ConcertEventModel.findOne(
    { key },
    { setlistsLastUpdated: 1, posterId: 1 },
  ).lean();
  const set: Record<string, unknown> = eventFields(c);
  const importedUpdate = c.event.setlists_last_updated;
  const storedNewer =
    stored?.setlistsLastUpdated &&
    (!importedUpdate || stored.setlistsLastUpdated > importedUpdate);
  if (!storedNewer) {
    set.setlists = (c.event.setlists ?? {}) as Setlists;
    set.setlistsLastUpdated = importedUpdate;
  }
  const ev = await ConcertEventModel.updateOne(
    { key },
    { $set: set },
    { upsert: true },
  );
  let inserted = ev.upsertedCount > 0;
  let changed = ev.modifiedCount > 0;

  // An existing stored poster is kept, so a second run changes nothing.
  if (c.poster && !stored?.posterId) {
    const bytes = /^posters\/[^/]+\.webp$/.test(c.poster)
      ? files[c.poster]
      : undefined;
    const size = bytes ? await imageSize(bytes) : null;
    if (bytes && size) {
      const poster = await ConcertPosterModel.create({
        data: Buffer.from(bytes),
        ...size,
        updatedAt: new Date(),
      });
      await ConcertEventModel.updateOne(
        { key },
        { $set: { posterId: poster._id } },
      );
      summary.posters++;
      changed = true;
    } else {
      summary.warnings.push(
        `${c.item.title}: poster file missing or unreadable`,
      );
    }
  }

  for (const entry of c.entries) {
    const status = STATUS[entry.status] ?? "planning";
    summary.entriesByStatus[status]++;
    const filter = { userId, eventKey: key, startDate: entry.start_date };
    const r = await ConcertModel.updateOne(
      filter,
      {
        $set: {
          status,
          score: entry.score ?? null,
          notes: entry.notes ?? "",
          endDate: entry.end_date,
        },
        $setOnInsert: { createdAt: entry.created_at ?? new Date() },
      },
      { upsert: true },
    );
    if (r.upsertedCount > 0) inserted = true;
    else if (r.modifiedCount > 0) changed = true;
  }
  return inserted ? "imported" : changed ? "updated" : "unchanged";
}

async function imageSize(
  bytes: Uint8Array,
): Promise<{ width: number; height: number } | null> {
  try {
    const meta = await sharp(bytes).metadata();
    return meta.width && meta.height
      ? { width: meta.width, height: meta.height }
      : null;
  } catch (e) {
    logger.warn("[tunelore] Imported poster is not readable", e);
    return null;
  }
}

/** Import a Medialore concert export into the user's account. */
export async function importMedialoreZip(
  userId: Types.ObjectId,
  zip: Uint8Array,
): Promise<ImportSummary> {
  const files = readZip(zip);
  const concerts = readManifest(files);
  const summary: ImportSummary = {
    imported: 0,
    updated: 0,
    skipped: 0,
    entriesByStatus: { planning: 0, completed: 0, dropped: 0 },
    posters: 0,
    warnings: [],
  };
  for (const [i, raw] of concerts.entries()) {
    const parsed = concertSchema.safeParse(raw);
    if (!parsed.success) {
      summary.skipped++;
      const title = (raw as any)?.item?.title ?? `#${i + 1}`;
      summary.warnings.push(
        `${title}: skipped, ${parsed.error.issues[0]?.message ?? "invalid"}`,
      );
      continue;
    }
    try {
      const r = await importConcert(userId, parsed.data, files, summary);
      if (r === "imported") summary.imported++;
      if (r === "updated") summary.updated++;
    } catch (e) {
      summary.skipped++;
      summary.warnings.push(
        `${parsed.data.item.title}: skipped, ${(e as Error).message}`,
      );
    }
  }
  return summary;
}
