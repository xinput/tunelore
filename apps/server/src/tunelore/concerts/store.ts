/** Tracked concerts: the shared event snapshot plus each user's own entries. */
import type { Types } from "mongoose";

import { UserModel } from "../../database/Models";
import { ConcertEventModel, ConcertModel } from "../models";
import { userTimezone } from "../wrapped/period";
import { serverTimezone } from "./env";
import type { ManualEdit } from "./manual";
import { isStageName } from "./setlistfm";
import {
  defaultEntry,
  fromManual,
  lastDay,
  localDate,
  localInstant,
  type Snapshot,
} from "./snapshot";
import { actName } from "./stats";
import { venueKey } from "./text";
import type {
  ConcertEntry,
  ConcertEvent,
  ParsedSetlist,
  Setlists,
} from "./types";

export type ConcertListItem = {
  entry: ConcertEntry;
  event: ConcertEvent;
  posterUrl: string | null;
};

export type EntryPatch = Partial<
  Pick<ConcertEntry, "status" | "score" | "notes" | "startDate" | "endDate">
>;

/** Public URL of the stored poster; a new poster gets a new id, so the URL changes. */
export function posterUrl(e: Pick<ConcertEvent, "posterId">): string | null {
  if (!e.posterId) return null;
  const v = e.posterId.getTimestamp().getTime();
  return `/tunelore/concerts/posters/${String(e.posterId)}.webp?v=${v}`;
}

/**
 * Store the snapshot of a newly tracked event. An existing snapshot (another
 * user tracked it first, or the import stored it) is kept as is; discovery
 * sync and setlist sync keep it current.
 */
export async function upsertEvent(s: Snapshot): Promise<ConcertEvent> {
  const { posterUrl: _image, ...fields } = s;
  const e = await ConcertEventModel.findOneAndUpdate(
    { key: s.key },
    { $setOnInsert: fields },
    { upsert: true, new: true, lean: true },
  );
  return e as ConcertEvent;
}

/**
 * Entries with the retired status "dropped" (old imports and "Did you go?
 * No" answers). The status is gone: a concert you did not go to is deleted.
 */
export async function deleteDroppedEntries(): Promise<number> {
  // The raw collection: the schema no longer knows the value.
  const r = await ConcertModel.collection.deleteMany({ status: "dropped" });
  return r.deletedCount;
}

/** Track an event for a user; the same event and start date is tracked once. */
export async function trackConcert(
  userId: Types.ObjectId,
  s: Snapshot,
  now: Date,
  tz: string,
): Promise<ConcertEntry> {
  const event = await upsertEvent(s);
  const defaults = defaultEntry(event, now, tz);
  const filter = { userId, eventKey: event.key, startDate: defaults.startDate };
  try {
    const entry = await ConcertModel.findOneAndUpdate(
      filter,
      {
        $setOnInsert: {
          ...filter,
          status: defaults.status,
          endDate: defaults.endDate,
        },
      },
      { upsert: true, new: true, lean: true },
    );
    return entry as ConcertEntry;
  } catch (e) {
    // A concurrent request inserted the same entry first
    if ((e as { code?: number }).code !== 11000) throw e;
    const entry = await ConcertModel.findOne(filter).lean<ConcertEntry>();
    if (!entry) throw e;
    return entry;
  }
}

export async function updateEntry(
  userId: Types.ObjectId,
  entryId: Types.ObjectId | string,
  patch: EntryPatch,
): Promise<ConcertEntry | null> {
  return ConcertModel.findOneAndUpdate(
    { _id: entryId, userId },
    { $set: patch },
    { new: true, runValidators: true, lean: true },
  ) as Promise<ConcertEntry | null>;
}

export async function deleteEntry(
  userId: Types.ObjectId,
  entryId: Types.ObjectId | string,
): Promise<boolean> {
  const r = await ConcertModel.deleteOne({ _id: entryId, userId });
  return r.deletedCount === 1;
}

/** The user's concerts: upcoming soonest first, past newest first (by last day). */
export async function listMine(
  userId: Types.ObjectId,
  now: Date,
  tz: string,
): Promise<{ upcoming: ConcertListItem[]; past: ConcertListItem[] }> {
  const entries = await ConcertModel.find({ userId }).lean<ConcertEntry[]>();
  const events = await ConcertEventModel.find({
    key: { $in: [...new Set(entries.map((e) => e.eventKey))] },
  }).lean<ConcertEvent[]>();
  const byKey = new Map(events.map((e) => [e.key, e]));
  const today = localDate(now, tz);
  const upcoming: ConcertListItem[] = [];
  const past: ConcertListItem[] = [];
  for (const entry of entries) {
    const event = byKey.get(entry.eventKey);
    if (!event) continue;
    const item = { entry, event, posterUrl: posterUrl(event) };
    (lastDay(event) >= today ? upcoming : past).push(item);
  }
  const start = (i: ConcertListItem) =>
    `${i.event.date}T${i.event.time ?? "20:00"}`;
  upcoming.sort((a, b) => start(a).localeCompare(start(b)));
  past.sort((a, b) => lastDay(b.event).localeCompare(lastDay(a.event)));
  return { upcoming, past };
}

export async function getDetail(
  userId: Types.ObjectId,
  key: string,
): Promise<{
  event: ConcertEvent;
  entries: ConcertEntry[];
  posterUrl: string | null;
} | null> {
  const event = await ConcertEventModel.findOne({ key }).lean<ConcertEvent>();
  if (!event) return null;
  const entries = await ConcertModel.find({ userId, eventKey: key })
    .sort({ startDate: 1 })
    .lean<ConcertEntry[]>();
  return { event, entries, posterUrl: posterUrl(event) };
}

/*
 * Setlists are keyed by act name, which can contain "." or start with "$"
 * ("Mr. Bungle", "$uicideboy$"), so they cannot be addressed by dotted
 * paths. The writes below are update pipelines instead: they change single
 * acts inside the stored object in one atomic update, so they do not undo
 * a setlist sync that wrote in between, as a read-then-$set would.
 */

/** The stored setlists without the acts `keep` rejects (`$$this` is {k, v}). */
function filterSetlists(keep: object) {
  return {
    $arrayToObject: {
      $filter: {
        input: { $objectToArray: { $ifNull: ["$setlists", {}] } },
        cond: keep,
      },
    },
  };
}

/**
 * Acts that are on the bill only because of setlists that now go (`drops`).
 * The setlist sync stores the acts it adds with their setlist.fm id, never
 * as headliner. Acts from a user or Eventim have no id, and those of a
 * setlist.fm event played at the venue the event is keyed by; they stay.
 */
function actsOnlyIn(
  e: ConcertEvent,
  drops: (s: ParsedSetlist) => boolean,
): string[] {
  const listed = (s: ParsedSetlist) =>
    e.source === "setlistfm" && e.sourceId.startsWith(`${s.venue_id}_`);
  return e.artists
    .filter((a) => {
      if (!a.mbid || a.headliner) return false;
      const own = Object.entries(e.setlists ?? {})
        .filter(([k]) => actName(k) === a.name)
        .map(([, s]) => s);
      return own.length > 0 && own.every((s) => drops(s) && !listed(s));
    })
    .map((a) => a.name);
}

/**
 * "Not part of this event": hide a festival stage and drop its setlists,
 * and the acts that only played there.
 */
export async function hideStage(key: string, venueId: string): Promise<void> {
  const event = await ConcertEventModel.findOne({ key }).lean<ConcertEvent>();
  if (!event) return;
  const gone = actsOnlyIn(event, (s) => s.venue_id === venueId);
  const id = { $literal: venueId };
  const hidden = { $ifNull: ["$hiddenVenues", []] };
  await ConcertEventModel.updateOne(
    { key },
    [
      {
        $set: {
          hiddenVenues: {
            $cond: [
              { $in: [id, hidden] },
              hidden,
              { $concatArrays: [hidden, [id]] },
            ],
          },
          setlists: filterSetlists({ $ne: ["$$this.v.venue_id", id] }),
          artists: {
            $filter: {
              input: "$artists",
              cond: { $not: [{ $in: ["$$this.name", { $literal: gone }] }] },
            },
          },
        },
      },
    ],
    { updatePipeline: true },
  );
}

/**
 * The user's name for a festival the providers list under one act, e.g.
 * Vainstream under its headliner's tour. The first provider title is kept
 * for undo.
 */
export async function nameFestival(
  key: string,
  name: string,
): Promise<ConcertEvent | null> {
  const event = await ConcertEventModel.findOne({ key }).lean<ConcertEvent>();
  if (!event) return null;
  return ConcertEventModel.findOneAndUpdate(
    { key },
    {
      $set: {
        title: name,
        originalTitle: event.originalTitle ?? event.title,
        isFestival: true,
      },
    },
    { new: true, lean: true },
  ) as Promise<ConcertEvent | null>;
}

/** "Not a festival": back to the provider's title. */
export async function unnameFestival(
  key: string,
): Promise<ConcertEvent | null> {
  const event = await ConcertEventModel.findOne({ key }).lean<ConcertEvent>();
  if (!event?.originalTitle) return event;
  return ConcertEventModel.findOneAndUpdate(
    { key },
    {
      $set: {
        title: event.originalTitle,
        originalTitle: null,
        isFestival: isStageName(event.venueName),
      },
    },
    { new: true, lean: true },
  ) as Promise<ConcertEvent | null>;
}

/** Probable setlists for acts of the event that have no setlist yet. */
export async function addProbableSetlists(
  key: string,
  setlists: Setlists,
): Promise<void> {
  const acts = Object.entries(setlists);
  if (acts.length === 0) return;
  // Each act is set only when the stored setlists have none for it
  let merged: object = { $ifNull: ["$setlists", {}] };
  for (const [act, setlist] of acts) {
    const field = { $literal: act };
    merged = {
      $setField: {
        field,
        input: merged,
        value: {
          $ifNull: [
            { $getField: { field, input: "$setlists" } },
            { $literal: setlist },
          ],
        },
      },
    };
  }
  await ConcertEventModel.updateOne({ key }, [{ $set: { setlists: merged } }], {
    updatePipeline: true,
  });
}

const DAY_MS = 86_400_000;

/** Days from one YYYY-MM-DD to another. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

/** The same local wall-clock time `days` later in `tz`. */
function shiftLocal(at: Date, days: number, tz: string): Date {
  const date = new Date(Date.parse(localDate(at, tz)) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
  return localInstant(date, time, tz);
}

/**
 * Entries of a moved event move with it: the start by the change of the
 * first day, the end by the change of the last day, each at the same local
 * time in the owner's timezone. Planned entries have no dates to move.
 */
async function moveEntries(
  key: string,
  before: Pick<ConcertEvent, "date" | "endDate">,
  after: Pick<ConcertEvent, "date" | "endDate">,
): Promise<void> {
  const startDays = daysBetween(before.date, after.date);
  const endDays = daysBetween(lastDay(before), lastDay(after));
  if (startDays === 0 && endDays === 0) return;
  const entries = await ConcertModel.find({
    eventKey: key,
    $or: [{ startDate: { $ne: null } }, { endDate: { $ne: null } }],
  }).lean<ConcertEntry[]>();
  if (entries.length === 0) return;
  const users = await UserModel.find(
    { _id: { $in: entries.map((e) => e.userId) } },
    { settings: 1 },
  ).lean();
  const tzOf = new Map(users.map((u) => [String(u._id), userTimezone(u)]));
  for (const entry of entries) {
    const tz = tzOf.get(String(entry.userId)) ?? serverTimezone();
    await ConcertModel.updateOne(
      { _id: entry._id },
      {
        $set: {
          startDate:
            entry.startDate && shiftLocal(entry.startDate, startDays, tz),
          endDate: entry.endDate && shiftLocal(entry.endDate, endDays, tz),
        },
      },
    );
  }
}

/**
 * New details for a manual event. Probable setlists of removed acts go. With
 * a changed date or venue the setlists found so far are from the wrong show:
 * they go too, with the acts the sync added from them, and the setlist sync
 * searches setlist.fm again.
 */
export async function editManualEvent(
  key: string,
  input: ManualEdit,
): Promise<ConcertEvent | "not-found" | "not-manual"> {
  const event = await ConcertEventModel.findOne({ key }).lean<ConcertEvent>();
  if (!event) return "not-found";
  if (event.source !== "manual") return "not-manual";
  const next = fromManual(input, key);
  const otherShow =
    next.date !== event.date ||
    venueKey(next.venueName, next.city).join("|") !==
      venueKey(event.venueName, event.city).join("|");
  const moved = otherShow || next.endDate !== event.endDate;
  // A shorter event only loses the setlists of the days cut off
  const end = lastDay(next);
  const gone = new Set(
    actsOnlyIn(event, (s) => !s.probable && (otherShow || s.date > end)),
  );
  const mbids = new Map(event.artists.map((a) => [a.name, a.mbid]));
  // The form sends the whole bill, with the acts the sync added
  const artists = next.artists
    .filter((a) => a.headliner || !gone.has(a.name))
    .map((a) => ({ ...a, mbid: mbids.get(a.name) ?? "" }));
  const acts = artists.map((a) => a.name);
  const fields = {
    title: next.title,
    date: next.date,
    endDate: next.endDate,
    venueName: next.venueName,
    city: next.city,
    isFestival: next.isFestival,
    artists,
    ...(moved ? { setlistfmVenueId: "" } : {}),
    ...(otherShow
      ? { setlistsCheckedAt: null, setlistsLastUpdated: null }
      : {}),
  };
  const updated = (await ConcertEventModel.findOneAndUpdate(
    { key },
    [
      {
        $set: {
          ...Object.fromEntries(
            Object.entries(fields).map(([k, v]) => [k, { $literal: v }]),
          ),
          setlists: filterSetlists({
            $cond: [
              { $eq: ["$$this.v.probable", true] },
              { $in: ["$$this.k", { $literal: acts }] },
              otherShow ? false : { $lte: ["$$this.v.date", end] },
            ],
          }),
        },
      },
    ],
    { new: true, lean: true, updatePipeline: true },
  )) as ConcertEvent;
  await moveEntries(key, event, next);
  return updated;
}
