import type { Types } from "mongoose";

import { getAllUsers } from "../../database/queries/user";
import { logger } from "../../tools/logger";
import { deliverNew, type Notifier } from "../alerts";
import { applyDiscovery } from "../concerts/discovery";
import { hiddenEventIds } from "../hidden";
import { EventModel, WatchlistModel, type TlEvent } from "../models";
import type { TlSettings } from "../models";
import { notify } from "../notifications";
import { getSettings, isSlotDue, setEventsSyncedAt } from "../settings";
import { watchedIds } from "../watchlist";
import { userTimezone } from "../wrapped/period";
import { deduplicateEvents } from "./dedupe";
import { fetchEventimEvents } from "./eventim";
import { withinRadius, type WatchedArtist } from "./geo";
import { fetchJambaseEvents } from "./jambase";
import { fetchTicketmasterEvents } from "./ticketmaster";

export type EventSyncDeps = { notifier: Notifier; now: () => Date };

const defaultDeps: EventSyncDeps = { notifier: notify, now: () => new Date() };

export function isDue(
  settings: TlSettings,
  now: Date,
  timeZone?: string,
): boolean {
  return isSlotDue(settings.events, now, timeZone);
}

function today(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export async function syncUserEvents(
  userId: Types.ObjectId,
  overrides: Partial<EventSyncDeps> = {},
): Promise<void> {
  const deps = { ...defaultDeps, ...overrides };
  const now = deps.now();
  const settings = await getSettings(userId);
  const { lat, lon, radiusKm, fallbackProviders } = settings.events;

  if (lat === null || lon === null) {
    logger.debug(
      `Tunelore: user ${userId} has no location, skipping event sync`,
    );
    return;
  }
  const watchlist = await WatchlistModel.findOne({ userId }).lean();
  if (!watchlist) {
    return;
  }

  const artists: WatchedArtist[] = [];
  for (const id of watchedIds(watchlist)) {
    const name = watchlist.names[id];
    if (name) {
      artists.push({ id, name });
    }
  }

  const eventim = await fetchEventimEvents(artists);
  let tm: TlEvent[] = [];
  let jb: TlEvent[] = [];
  if (eventim.hadError && fallbackProviders) {
    const [tmRes, jbRes] = await Promise.allSettled([
      fetchTicketmasterEvents(lat, lon, radiusKm, artists),
      // One request per artist from a monthly quota: only those Eventim missed
      fetchJambaseEvents(eventim.failed),
    ]);
    if (tmRes.status === "fulfilled") {
      tm = tmRes.value;
    } else {
      logger.error("Tunelore: Ticketmaster fallback failed", tmRes.reason);
    }
    if (jbRes.status === "fulfilled") {
      jb = jbRes.value;
    } else {
      logger.error("Tunelore: JamBase fallback failed", jbRes.reason);
    }
  }

  const events = deduplicateEvents([...eventim.events, ...tm, ...jb]);
  if (events.length > 0) {
    await EventModel.bulkWrite(
      events.map((e) => ({
        updateOne: { filter: { id: e.id }, update: { $set: e }, upsert: true },
      })),
    );
  }

  // Drop upcoming Eventim rows that a clean search no longer returns (matching rules changed, show cancelled)
  let dropped: string[] = [];
  if (eventim.searched.length > 0) {
    const kept = new Set(eventim.events.map((e) => e.id));
    const stored = await EventModel.find({
      provider: "eventim",
      artistId: { $in: eventim.searched },
      datetime: { $gte: today(now) },
    })
      .select({ id: 1 })
      .lean();
    const stale = stored.map((e) => e.id).filter((id) => !kept.has(id));
    if (stale.length > 0) {
      await EventModel.deleteMany({ id: { $in: stale } });
    }
    dropped = stale;
  }

  // Tracked concerts follow date and venue changes and get delisted.
  try {
    await applyDiscovery(eventim.events, dropped, now);
  } catch (e) {
    logger.error("Tunelore: updating tracked concerts failed", e);
  }

  // A first run that fetched nothing would baseline nothing and alert all later.
  if (
    settings.baselineAt.events === null &&
    eventim.hadError &&
    events.length === 0
  ) {
    logger.warn(
      `Tunelore: event providers failed for user ${userId} before the first baseline, retrying next tick`,
    );
    return;
  }

  const day = today(now);
  const candidates = events.filter(
    (e) =>
      withinRadius(e, lat, lon, radiusKm) && e.datetime.slice(0, 10) >= day,
  );
  // Hidden events still go into the ledger (so restoring them never re-alerts),
  // they are only left out of the notification.
  const hidden = await hiddenEventIds(userId);
  const notifier: Notifier = async (uid, kind, items) => {
    const visible = items.filter((e) => !hidden.has(e.id));
    if (visible.length > 0) await deps.notifier(uid, kind, visible);
  };
  const { baseline, sent } = await deliverNew(
    userId,
    "event",
    candidates,
    notifier,
    now,
  );
  logger.info(
    `[tunelore] concert sync for user ${userId}: ${artists.length} artists, ${events.length} events found, ${candidates.length} in radius, ${baseline ? "baseline written" : `${sent} new`}`,
  );
  await setEventsSyncedAt(userId, now);
}

export async function runEventSync(
  overrides: Partial<EventSyncDeps> = {},
): Promise<void> {
  const deps = { ...defaultDeps, ...overrides };
  const users = await getAllUsers(false);
  for (const user of users) {
    try {
      if (isDue(await getSettings(user._id), deps.now(), userTimezone(user))) {
        await syncUserEvents(user._id, deps);
      }
    } catch (e) {
      logger.error(`Tunelore event sync failed for user ${user._id}`, e);
    }
  }
}

/** Stored events for the user's watched artists: within radius and upcoming. */
export async function feedEvents(
  userId: Types.ObjectId,
  now = new Date(),
): Promise<TlEvent[]> {
  const { events } = await getSettings(userId);
  const watchlist = await WatchlistModel.findOne({ userId }).lean();
  if (!watchlist || events.lat === null || events.lon === null) {
    return [];
  }
  const { lat, lon, radiusKm } = events;
  const day = today(now);
  const hidden = await hiddenEventIds(userId);
  const found = await EventModel.find({
    artistId: { $in: watchedIds(watchlist) },
    datetime: { $gte: day },
    id: { $nin: [...hidden] },
  })
    .sort({ datetime: 1 })
    .lean();
  return found.filter((e) => withinRadius(e, lat, lon, radiusKm));
}
