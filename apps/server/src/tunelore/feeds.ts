import type { Types } from "mongoose";

import { eventimProductId } from "./concerts/snapshot";
import { haversineKm, withinRadius } from "./events/geo";
import { groupEventsForDisplay, type DisplayEvent } from "./events/group";
import { feedEvents } from "./events/sync";
import { hiddenEventIds } from "./hidden";
import {
  ConcertModel,
  EventModel,
  ReleaseModel,
  WatchlistModel,
  releaseArtistIds,
  releasesBy,
  type Release,
} from "./models";
import { getPlayCounts } from "./playCounts";
import { getSettings } from "./settings";
import { watchedIds } from "./watchlist";

export type Reasons = { followed: boolean; plays: number };
export type ReleaseFeedItem = Release & { reasons: Reasons };
export type EventFeedItem = DisplayEvent & {
  plays: number;
  distanceKm: number;
  /** The user tracks this concert ("I'm going"). */
  going: boolean;
};

const RELEASE_LIMIT = 200;
const RADAR_LIMIT = 3;

type Scope = {
  counts: Map<string, number>;
  threshold: number;
  followed: Set<string>;
};

async function loadScope(userId: Types.ObjectId, now: Date): Promise<Scope> {
  const settings = await getSettings(userId);
  const watchlist = await WatchlistModel.findOne({ userId }).lean();
  return {
    counts: await getPlayCounts(userId, settings.scope.windowDays, now),
    threshold: settings.scope.playThreshold,
    followed: new Set(watchlist?.followedIds ?? []),
  };
}

/** Window play count when it reaches the threshold, else 0. */
function playsFor(scope: Scope, artistId: string | null): number {
  const count = artistId === null ? 0 : (scope.counts.get(artistId) ?? 0);
  return count >= scope.threshold ? count : 0;
}

function toReleaseItem(scope: Scope, r: Release): ReleaseFeedItem {
  const ids = releaseArtistIds(r);
  return {
    ...r,
    reasons: {
      followed: ids.some((id) => scope.followed.has(id)),
      plays: Math.max(0, ...ids.map((id) => playsFor(scope, id))),
    },
  };
}

function toEventItem(
  scope: Scope,
  e: DisplayEvent,
  lat: number,
  lon: number,
  going: Set<string> = new Set(),
): EventFeedItem {
  const ids = [e.id, ...e.artists.flatMap((a) => a.eventIds)];
  return {
    ...e,
    going: ids.some((id) => going.has(eventimProductId(id) ?? "")),
    plays: Math.max(0, ...e.artists.map((a) => playsFor(scope, a.artistId))),
    distanceKm:
      Math.round(haversineKm(lat, lon, e.venueLat!, e.venueLon!) * 10) / 10,
  };
}

const newestFirst = { releaseDate: -1, firstSeenAt: -1 } as const;

export async function releaseFeed(
  userId: Types.ObjectId,
  now = new Date(),
): Promise<ReleaseFeedItem[]> {
  const watchlist = await WatchlistModel.findOne({ userId }).lean();
  if (!watchlist) {
    return [];
  }
  const scope = await loadScope(userId, now);
  const releases = await ReleaseModel.find(releasesBy(watchedIds(watchlist)))
    .sort(newestFirst)
    .limit(RELEASE_LIMIT)
    .lean();
  return releases.map((r) => toReleaseItem(scope, r));
}

/** Eventim product ids of the concerts the user tracks. */
async function goingProducts(userId: Types.ObjectId): Promise<Set<string>> {
  const keys: string[] = await ConcertModel.distinct("eventKey", {
    userId,
    eventKey: /^eventim:/,
  });
  return new Set(keys.map((k) => k.slice("eventim:".length)));
}

export async function eventFeed(
  userId: Types.ObjectId,
  now = new Date(),
): Promise<EventFeedItem[]> {
  const { events } = await getSettings(userId);
  if (events.lat === null || events.lon === null) {
    return [];
  }
  const { lat, lon } = events;
  const scope = await loadScope(userId, now);
  const going = await goingProducts(userId);
  return groupEventsForDisplay(await feedEvents(userId, now)).map((e) =>
    toEventItem(scope, e, lat, lon, going),
  );
}

export async function artistRadar(
  userId: Types.ObjectId,
  artistId: string,
  now = new Date(),
): Promise<{ releases: ReleaseFeedItem[]; events: EventFeedItem[] }> {
  const { events: loc } = await getSettings(userId);
  const scope = await loadScope(userId, now);
  const releases = await ReleaseModel.find(releasesBy([artistId]))
    .sort(newestFirst)
    .limit(RADAR_LIMIT)
    .lean();

  let events: EventFeedItem[] = [];
  if (loc.lat !== null && loc.lon !== null) {
    const { lat, lon, radiusKm } = loc;
    const day = now.toISOString().slice(0, 10);
    const hidden = await hiddenEventIds(userId);
    const found = await EventModel.find({
      artistId,
      datetime: { $gte: day },
      id: { $nin: [...hidden] },
    })
      .sort({ datetime: 1 })
      .lean();
    events = groupEventsForDisplay(
      found.filter((e) => withinRadius(e, lat, lon, radiusKm)),
    )
      .slice(0, RADAR_LIMIT)
      .map((e) => toEventItem(scope, e, lat, lon));
  }
  return { releases: releases.map((r) => toReleaseItem(scope, r)), events };
}
