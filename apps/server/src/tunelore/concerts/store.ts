/** Tracked concerts: the shared event snapshot plus each user's own entries. */
import type { Types } from "mongoose";

import { ConcertEventModel, ConcertModel } from "../models";
import type { ManualEdit } from "./manual";
import { isStageName } from "./setlistfm";
import {
  defaultEntry,
  fromManual,
  lastDay,
  localDate,
  type Snapshot,
} from "./snapshot";
import type { ConcertEntry, ConcertEvent, Setlists } from "./types";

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
 * Entries with the retired status "dropped" (Medialore imports, old "Did you
 * go? No" answers). The status is gone: a concert you did not go to is deleted.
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

/** "Not part of this event": hide a festival stage and drop its setlists. */
export async function hideStage(key: string, venueId: string): Promise<void> {
  const event = await ConcertEventModel.findOne({ key }).lean<ConcertEvent>();
  if (!event) return;
  const setlists = Object.fromEntries(
    Object.entries(event.setlists).filter(([, s]) => s.venue_id !== venueId),
  );
  await ConcertEventModel.updateOne(
    { key },
    { $addToSet: { hiddenVenues: venueId }, $set: { setlists } },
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
  const event = await ConcertEventModel.findOne({ key }).lean<ConcertEvent>();
  if (!event) return;
  const added = Object.entries(setlists).filter(
    ([act]) => !event.setlists[act],
  );
  if (added.length === 0) return;
  await ConcertEventModel.updateOne(
    { key },
    { $set: { setlists: { ...event.setlists, ...Object.fromEntries(added) } } },
  );
}

/**
 * New details for a manual event. Probable setlists of removed acts go;
 * a changed date or venue makes the setlist sync search setlist.fm again.
 */
export async function editManualEvent(
  key: string,
  input: ManualEdit,
): Promise<ConcertEvent | "not-found" | "not-manual"> {
  const event = await ConcertEventModel.findOne({ key }).lean<ConcertEvent>();
  if (!event) return "not-found";
  if (event.source !== "manual") return "not-manual";
  const next = fromManual(input, key);
  const acts = new Set(next.artists.map((a) => a.name));
  const setlists = Object.fromEntries(
    Object.entries(event.setlists).filter(
      ([act, s]) => !s.probable || acts.has(act),
    ),
  );
  const moved =
    next.date !== event.date ||
    next.endDate !== event.endDate ||
    next.venueName !== event.venueName;
  return (await ConcertEventModel.findOneAndUpdate(
    { key },
    {
      $set: {
        title: next.title,
        date: next.date,
        endDate: next.endDate,
        venueName: next.venueName,
        city: next.city,
        isFestival: next.isFestival,
        artists: next.artists,
        setlists,
        ...(moved ? { setlistfmVenueId: "" } : {}),
      },
    },
    { new: true, lean: true },
  )) as ConcertEvent;
}
