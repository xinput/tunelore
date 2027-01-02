/** REST API of concert tracking, mounted at /tunelore/concerts. */
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { isValidObjectId, type Types } from "mongoose";
import multer from "multer";
import { z } from "zod";

import { ArtistModel, TrackModel } from "../../database/Models";
import { logger } from "../../tools/logger";
import { logged, validate } from "../../tools/middleware";
import type { LoggedRequest } from "../../tools/types";
import {
  ConcertEventModel,
  ConcertModel,
  EventModel,
  type TlEvent,
} from "../models";
import { triggerPosterJob } from "../scheduler";
import { userTimezone } from "../wrapped/period";
import { inBackground } from "./background";
import { concertsEnv } from "./env";
import { fanStats } from "./fan";
import { forecast } from "./forecast";
import { importAttended } from "./importSetlistfm";
import { linkLineup, linkStats, liveForArtist, liveForSong } from "./live";
import { manualKey } from "./manual";
import { findPoster, pickerCandidates } from "./posters/search";
import {
  isAllowedPosterUrl,
  MAX_UPLOAD_BYTES,
  PosterError,
  readPoster,
  savePoster,
  storePosterFromUrl,
  toWebp,
} from "./posters/store";
import { resolveSnapshot, searchConcerts } from "./search";
import { getSetlistfmClient } from "./setlistfm";
import {
  MAX_EVENT_DAYS,
  promoteFestival,
  refreshSetlists,
  syncEvent,
} from "./setlists";
import { fromManual, fromTlEvent } from "./snapshot";
import { concertStats } from "./stats";
import {
  addProbableSetlists,
  deleteEntry,
  editManualEvent,
  getDetail,
  hideStage,
  listMine,
  nameFestival,
  posterUrl,
  trackConcert,
  unnameFestival,
  updateEntry,
} from "./store";
import type { ConcertEvent } from "./types";

export const router = Router();

const posterUpload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: MAX_UPLOAD_BYTES },
});

/** Multer as a route step that answers 413 for a file over the limit. */
function single(upload: multer.Multer) {
  const handler = upload.single("file");
  return (req: Request, res: Response, next: NextFunction) =>
    handler(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
        res.status(413).send({ error: "File too large" });
        return;
      }
      next(err);
    });
}

const keyParam = z.string().regex(/^(eventim|setlistfm|manual):[^\s/]{1,100}$/);
const searchSchema = z.object({
  query: z.string().trim().min(1).max(100),
  city: z.string().trim().max(100).optional(),
  year: z.coerce.number().int().min(1950).max(2100).optional(),
  nearby: z.enum(["0", "1"]).default("1"),
  page: z.coerce.number().int().min(1).max(50).default(1),
  only: z.enum(["upcoming", "past"]).optional(),
});
/** A search hit by key, or a discovered event ("I'm going") by its id. */
const trackSchema = z.object({
  key: keyParam.optional(),
  eventId: z.string().min(1).max(200).optional(),
});
const entryPatchSchema = z.object({
  status: z.enum(["planning", "completed"]).optional(),
  score: z.number().min(0).max(10).nullable().optional(),
  notes: z.string().max(5000).optional(),
  startDate: z.coerce.date().nullable().optional(),
  endDate: z.coerce.date().nullable().optional(),
});
const hideStageSchema = z.object({ venueId: z.string().min(1).max(64) });
const festivalSchema = z.object({ name: z.string().trim().min(1).max(120) });
const posterPickSchema = z.object({ imageUrl: z.url().max(2000) });
const DAY_MS = 24 * 60 * 60 * 1000;
/** A real calendar day in a year a concert can have; "2025-02-30" is none. */
const isoDate = z
  .string()
  .regex(/^(19|20)\d{2}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
  }, "Not a date");
const manualFields = {
  title: z.string().trim().min(1).max(200),
  date: isoDate,
  endDate: isoDate.optional(),
  venueName: z.string().trim().min(1).max(200),
  city: z.string().trim().max(100),
  isFestival: z.boolean(),
  artists: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        headliner: z.boolean(),
      }),
    )
    .min(1)
    .max(100),
};
const endNotBefore = (b: { date: string; endDate?: string }) =>
  !b.endDate || b.endDate >= b.date;
const notTooLong = (b: { date: string; endDate?: string }) =>
  !b.endDate ||
  (Date.parse(b.endDate) - Date.parse(b.date)) / DAY_MS < MAX_EVENT_DAYS;
const TOO_LONG = { message: `An event lasts at most ${MAX_EVENT_DAYS} days` };
const manualSchema = z
  .object({
    ...manualFields,
    sourceUrl: z
      .string()
      .regex(
        /^https:\/\/www\.concertarchives\.org\/concerts\/[a-z0-9-]{1,150}$/,
      )
      .optional(),
    probableSetlists: z
      .array(
        z.object({
          act: z.string().trim().min(1).max(200),
          date: isoDate,
          url: z
            .string()
            .regex(/^https:\/\/www\.setlist\.fm\/setlist\/\S{1,300}\.html$/),
          songs: z.array(z.string().trim().min(1).max(200)).min(1).max(100),
        }),
      )
      .max(100)
      .optional(),
  })
  .refine(endNotBefore, { message: "End date is before the date" })
  .refine(notTooLong, TOO_LONG)
  .refine(
    (b) =>
      (b.probableSetlists ?? []).every((p) =>
        b.artists.some((a) => a.name === p.act),
      ),
    { message: "A setlist names an act that is not in the lineup" },
  );
const manualEditSchema = z
  .object(manualFields)
  .refine(endNotBefore, { message: "End date is before the date" })
  .refine(notTooLong, TOO_LONG);
const setlistfmImportSchema = z.object({
  username: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_.-]{1,64}$/),
});

function tzOf(req: Request): string {
  return userTimezone((req as LoggedRequest).user);
}

/** The event key from the URL, or a 404 answer. */
function eventKey(req: Request, res: Response): string | null {
  const parsed = keyParam.safeParse(req.params.key);
  if (!parsed.success) {
    res.status(404).end();
    return null;
  }
  return parsed.data;
}

/** True when the user tracks the event; shared event data is only changed by its users. */
async function tracks(req: Request, key: string): Promise<boolean> {
  const { user } = req as LoggedRequest;
  return Boolean(
    await ConcertModel.exists({ userId: user._id, eventKey: key }),
  );
}

/**
 * Whether the user may change the shared event: they track it (else 404)
 * and, for a manual event with a known creator, they created it (else 403).
 * Answers the request and returns false when not allowed.
 */
async function mayEdit(
  req: Request,
  res: Response,
  key: string,
): Promise<boolean> {
  if (!(await tracks(req, key))) {
    res.status(404).end();
    return false;
  }
  if (!isCreatorOrUnowned(req, await eventCreator(key))) {
    res.status(403).send({ error: "Only the user who added it can change it" });
    return false;
  }
  return true;
}

async function eventCreator(key: string) {
  const e = await ConcertEventModel.findOne({ key }, { createdBy: 1 }).lean();
  return e?.createdBy ?? null;
}

function isCreatorOrUnowned(
  req: Request,
  createdBy: Types.ObjectId | null,
): boolean {
  const { user } = req as LoggedRequest;
  return !createdBy || createdBy.equals(user._id);
}

router.get("/", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  res.send(await listMine(user._id, new Date(), tzOf(req)));
});

router.get("/status", logged, (_req, res) => {
  const env = concertsEnv();
  res.send({
    setlistfm: Boolean(env.setlistfmKey),
    degoog: Boolean(env.degoogUrl),
  });
});

router.get("/search", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const q = validate(req.query, searchSchema);
  res.send(
    await searchConcerts(
      user._id,
      {
        query: q.query,
        city: q.city || undefined,
        year: q.year,
        nearby: q.nearby === "1",
        page: q.page,
        only: q.only,
      },
      new Date(),
      tzOf(req),
    ),
  );
});

router.post("/track", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const body = validate(req.body, trackSchema);
  let snapshot = null;
  if (body.eventId) {
    const e = await EventModel.findOne({ id: body.eventId }).lean<TlEvent>();
    snapshot = e ? fromTlEvent(e) : null;
  } else if (body.key) {
    snapshot = await resolveSnapshot(body.key);
  }
  if (!snapshot) {
    res.status(404).send({ error: "Event not found; search for it again." });
    return;
  }
  const now = new Date();
  const entry = await trackConcert(user._id, snapshot, now, tzOf(req));
  // Posters and festival stages are fetched in the background.
  const { key: snapKey, posterUrl: image } = snapshot;
  if (image) inBackground("poster", () => storePosterIfMissing(snapKey, image));
  inBackground("festival", () => promoteFestival(snapKey, now));
  res.send(entry);
});

router.post("/manual", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const body = validate(req.body, manualSchema);
  const key = manualKey(body.sourceUrl);
  const snapshot = { ...fromManual(body, key), createdBy: user._id };
  const now = new Date();
  const entry = await trackConcert(user._id, snapshot, now, tzOf(req));
  // The event may exist already (another user added it first); then only
  // its creator adds setlists to it.
  if (isCreatorOrUnowned(req, await eventCreator(key)))
    await addProbableSetlists(key, snapshot.setlists);
  const event = await ConcertEventModel.findOne({ key }).lean<ConcertEvent>();
  if (event) inBackground("setlists", () => syncEvent(event, now));
  res.send(entry);
});

async function storePosterIfMissing(key: string, url: string): Promise<void> {
  const e = await ConcertEventModel.findOne({ key }, { posterId: 1 }).lean();
  if (e && !e.posterId) await storePosterFromUrl(key, url);
}

router.patch("/entries/:id", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  if (!isValidObjectId(req.params.id)) {
    res.status(404).end();
    return;
  }
  const patch = validate(req.body, entryPatchSchema);
  const entry = await updateEntry(user._id, String(req.params.id), patch);
  if (!entry) res.status(404).end();
  else res.send(entry);
});

router.delete("/entries/:id", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const ok =
    isValidObjectId(req.params.id) &&
    (await deleteEntry(user._id, String(req.params.id)));
  res.status(ok ? 204 : 404).end();
});

router.get("/events/:key", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const key = eventKey(req, res);
  if (!key) return;
  const detail = await getDetail(user._id, key);
  if (!detail) {
    res.status(404).end();
    return;
  }
  const lineup = await linkLineup(detail.event.artists.map((a) => a.name));
  res.send({ ...detail, lineup });
});

/** Listening history with the act on the bill the user played most. */
router.get("/events/:key/fan", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const key = eventKey(req, res);
  if (!key) return;
  const event = await ConcertEventModel.findOne({ key }, { artists: 1 }).lean();
  if (!event) {
    res.status(404).end();
    return;
  }
  res.send({ fan: await fanStats(user._id, event) });
});

/** What the act the user played most has been playing lately (setlist.fm). */
router.get("/events/:key/forecast", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const key = eventKey(req, res);
  if (!key) return;
  const event = await ConcertEventModel.findOne(
    { key },
    { artists: 1, date: 1 },
  ).lean();
  if (!event) {
    res.status(404).end();
    return;
  }
  try {
    res.send({ forecast: await forecast(user._id, event) });
  } catch (e) {
    // A setlist.fm outage or rate limit only hides the look.
    logger.warn(`[tunelore] Setlist forecast for ${key} failed`, e);
    res.send({ forecast: null });
  }
});

router.post("/events/:key/refresh", logged, async (req, res) => {
  const key = eventKey(req, res);
  if (!key) return;
  if (!(await tracks(req, key))) {
    res.status(404).end();
    return;
  }
  const result = await refreshSetlists(key, new Date());
  if (result === "too-soon") res.status(429).send({ result });
  else if (result === "disabled") res.status(503).send({ result });
  else res.send({ result });
});

router.post("/events/:key/hide-stage", logged, async (req, res) => {
  const key = eventKey(req, res);
  if (!key) return;
  const { venueId } = validate(req.body, hideStageSchema);
  if (!(await mayEdit(req, res, key))) return;
  await hideStage(key, venueId);
  res.status(204).end();
});

router.put("/events/:key/festival", logged, async (req, res) => {
  const key = eventKey(req, res);
  if (!key) return;
  const { name } = validate(req.body, festivalSchema);
  if (!(await mayEdit(req, res, key))) return;
  const event = await nameFestival(key, name);
  if (!event) {
    res.status(404).end();
    return;
  }
  // The rest of the lineup, and a poster that names the festival
  const now = new Date();
  inBackground("festival setlists", () => syncEvent(event, now));
  if (!event.posterId) inBackground("poster", () => findPoster(event, now));
  res.send(event);
});

router.delete("/events/:key/festival", logged, async (req, res) => {
  const key = eventKey(req, res);
  if (!key) return;
  if (!(await mayEdit(req, res, key))) return;
  const event = await unnameFestival(key);
  if (!event) res.status(404).end();
  else res.send(event);
});

router.put("/events/:key/manual", logged, async (req, res) => {
  const key = eventKey(req, res);
  if (!key) return;
  const body = validate(req.body, manualEditSchema);
  if (!(await mayEdit(req, res, key))) return;
  const event = await editManualEvent(key, body);
  if (event === "not-found") {
    res.status(404).end();
    return;
  }
  if (event === "not-manual") {
    res.status(400).send({ error: "Only manual concerts can be edited" });
    return;
  }
  inBackground("setlists", () => syncEvent(event, new Date()));
  res.send(event);
});

router.get("/events/:key/posters", logged, async (req, res) => {
  const key = eventKey(req, res);
  if (!key) return;
  const { user } = req as LoggedRequest;
  if (!concertsEnv().degoogUrl) {
    res.status(503).send({ error: "Poster search is not configured" });
    return;
  }
  const detail = await getDetail(user._id, key);
  if (!detail || detail.entries.length === 0) {
    res.status(404).end();
    return;
  }
  res.send(await pickerCandidates(detail.event));
});

router.post(
  "/events/:key/poster",
  logged,
  single(posterUpload),
  async (req, res) => {
    const key = eventKey(req, res);
    if (!key) return;
    if (!(await tracks(req, key))) {
      res.status(404).end();
      return;
    }
    const file = (req as Request & { file?: Express.Multer.File }).file;
    if (file) {
      try {
        await savePoster(key, await toWebp(file.buffer), "");
      } catch (e) {
        if (!(e instanceof PosterError)) throw e;
        res.status(400).send({ error: "That file is not an image" });
        return;
      }
    } else {
      const { imageUrl } = validate(req.body, posterPickSchema);
      if (
        !isAllowedPosterUrl(imageUrl) ||
        !(await storePosterFromUrl(key, imageUrl))
      ) {
        res.status(400).send({ error: "That image could not be loaded" });
        return;
      }
    }
    const { user } = req as LoggedRequest;
    const detail = await getDetail(user._id, key);
    res.send({ posterUrl: detail ? posterUrl(detail.event) : null });
  },
);

// No login: <img> tags load these, and a poster is no secret.
router.get("/posters/:file", async (req, res) => {
  const m = /^([0-9a-f]{24})\.webp$/.exec(req.params.file ?? "");
  const poster = m ? await readPoster(m[1]!) : null;
  if (!poster) {
    res.status(404).end();
    return;
  }
  res
    .set("Content-Type", "image/webp")
    .set("Cache-Control", "public, max-age=31536000, immutable")
    .send(Buffer.from(poster.data.buffer ?? poster.data));
});

router.get("/stats", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const stats = await concertStats(user._id);
  res.send(stats && { ...stats, ...(await linkStats(stats)) });
});

/** "Seen live" on an artist page; the artist is a Spotify id. */
router.get("/live/artist/:id", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const artist = await ArtistModel.findOne({ id: req.params.id }, { name: 1 });
  res.send(
    artist
      ? await liveForArtist(user._id, artist.name)
      : { count: 0, songsHeard: 0, concerts: [] },
  );
});

/** "Heard live" on a song page; the track is a Spotify id. */
router.get("/live/track/:id", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const track = await TrackModel.findOne(
    { id: req.params.id },
    { name: 1, artists: 1 },
  );
  if (!track) {
    res.send({ count: 0, concerts: [] });
    return;
  }
  const artists = await ArtistModel.find(
    { id: { $in: track.artists } },
    { name: 1 },
  );
  res.send(
    await liveForSong(
      user._id,
      track.name,
      artists.map((a) => a.name),
    ),
  );
});

router.post("/import/setlistfm", logged, async (req, res) => {
  const { user } = req as LoggedRequest;
  const { username } = validate(req.body, setlistfmImportSchema);
  if (!getSetlistfmClient()) {
    res.status(503).send({ error: "setlist.fm is not configured" });
    return;
  }
  const result = await importAttended(
    user._id,
    username,
    new Date(),
    tzOf(req),
  );
  inBackground("poster search", triggerPosterJob);
  res.send(result);
});
