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
/** All posters of one import together. */
const MAX_TOTAL_BYTES = 250 * 1024 * 1024;

export class MedialoreImportError extends Error {
  override name = "MedialoreImportError";
}

export type ImportSummary = {
  imported: number;
  updated: number;
  skipped: number;
  /** Medialore's statuses; dropped entries are counted but not imported. */
  entriesByStatus: Record<ConcertStatus | "dropped", number>;
  posters: number;
  warnings: string[];
};

const STATUS: Record<string, ConcertStatus | "dropped"> = {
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

/** Links shown on the page or fetched by the server: https only, anything else is dropped. */
const httpsUrl = z
  .string()
  .optional()
  .transform((v) => (v && /^https:\/\/[^\s]+$/i.test(v) ? v : ""));

const concertSchema = z.object({
  item: z.object({
    media_id: z.string().min(1),
    source: z.enum(["eventim", "setlistfm"]),
    title: z.string().min(1),
  }),
  entries: z
    .array(
      z.object({
        status: z.string(),
        score: z.number().min(0).max(10).nullable().optional(),
        notes: z.string().nullable().optional(),
        start_date: instant,
        end_date: instant,
        created_at: instant,
      }),
    )
    .min(1, "no entries"),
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
    ticket_url: httpsUrl,
    poster_source_url: httpsUrl,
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

const POSTER_PATH = /^posters\/[^/]+\.webp$/;

function unzip(zip: Uint8Array, keep: (name: string, size: number) => boolean) {
  try {
    return unzipSync(zip, { filter: (f) => keep(f.name, f.originalSize) });
  } catch (e) {
    if (e instanceof MedialoreImportError) throw e;
    throw new MedialoreImportError("The file is not a zip.");
  }
}

/**
 * The manifest first, then only the posters it references, so a zip full of
 * other or huge entries is never inflated.
 */
function readZip(
  zip: Uint8Array,
  maxTotalBytes: number,
): { files: Record<string, Uint8Array>; concerts: unknown[] } {
  const manifest = unzip(
    zip,
    (name, size) => name === "manifest.json" && size <= MAX_FILE_BYTES,
  );
  const concerts = readManifest(manifest);
  const wanted = new Set(
    concerts
      .map((c) => (c as { poster?: unknown })?.poster)
      .filter((p): p is string => typeof p === "string" && POSTER_PATH.test(p)),
  );
  let total = 0;
  const posters = unzip(zip, (name, size) => {
    if (!wanted.has(name) || size > MAX_FILE_BYTES) return false;
    total += size;
    if (total > maxTotalBytes)
      throw new MedialoreImportError("The posters in the file are too large.");
    return true;
  });
  return { files: posters, concerts };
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
  // Shared event data belongs to its users: an event someone else tracks is not changed.
  const othersTrack =
    stored !== null &&
    Boolean(
      await ConcertModel.exists({ eventKey: key, userId: { $ne: userId } }),
    );
  const importedUpdate = c.event.setlists_last_updated;
  const storedNewer =
    stored?.setlistsLastUpdated &&
    (!importedUpdate || stored.setlistsLastUpdated > importedUpdate);
  if (!storedNewer) {
    set.setlists = (c.event.setlists ?? {}) as Setlists;
    set.setlistsLastUpdated = importedUpdate;
  }
  // Without a stored or imported poster, the nightly poster search takes it up again.
  const bytes =
    c.poster && POSTER_PATH.test(c.poster) ? files[c.poster] : undefined;
  const size = bytes && !stored?.posterId ? await imageSize(bytes) : null;
  if (!stored?.posterId && !size) set.posterSearchedAt = null;
  const ev = othersTrack
    ? { upsertedCount: 0, modifiedCount: 0 }
    : await ConcertEventModel.updateOne(
        { key },
        { $set: set },
        { upsert: true },
      );
  let inserted = ev.upsertedCount > 0;
  let changed = ev.modifiedCount > 0;

  // An existing stored poster is kept, so a second run changes nothing.
  if (c.poster && !stored?.posterId) {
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
    // Tunelore keeps only concerts you plan or went to.
    if (status === "dropped") continue;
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
  opts: { maxTotalBytes?: number } = {},
): Promise<ImportSummary> {
  const { files, concerts } = readZip(
    zip,
    opts.maxTotalBytes ?? MAX_TOTAL_BYTES,
  );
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
