/**
 * Wrapped's live slide: the concerts the user went to in the year. Computed
 * on every request, not cached with the rest of Wrapped: the cache is keyed
 * on plays, and marking a past concert as attended changes no play.
 */
import type { Types } from "mongoose";

import { ArtistModel, InfosModel } from "../../database/Models";
import type { User } from "../../database/schemas/user";
import { billFavourite } from "../concerts/fan";
import { acts, completedConcerts, heardSongs } from "../concerts/stats";
import type { ConcertEvent } from "../concerts/types";
import { pickImage } from "./queries";
import type { WrappedConcerts } from "./types";

const DAY_MS = 86_400_000;
/** Plays this many days before a show are compared with as many after it. */
export const AFTERGLOW_DAYS = 30;

type Afterglow = NonNullable<WrappedConcerts["afterglow"]>;

function byName(a: [string, number], b: [string, number]): number {
  return b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
}

/** The act seen at the most shows, or null when none was seen twice. */
function mostSeen(events: ConcertEvent[]): WrappedConcerts["mostSeen"] {
  const shows = new Map<string, number>();
  for (const e of events) {
    for (const act of acts(e)) shows.set(act, (shows.get(act) ?? 0) + 1);
  }
  const [best] = [...shows.entries()].sort(byName);
  return best && best[1] > 1 ? { name: best[0], shows: best[1] } : null;
}

function playsBetween(
  userId: Types.ObjectId,
  artistId: string,
  start: Date,
  end: Date,
): Promise<number> {
  return InfosModel.countDocuments({
    owner: userId,
    primaryArtistId: artistId,
    blacklistedBy: { $exists: false },
    played_at: { $gte: start, $lt: end },
  });
}

/**
 * The show after which the user played its act most more than before it:
 * plays in the AFTERGLOW_DAYS after the show day against those before it.
 * The show day itself counts for neither. Shows whose window is not over yet
 * are left out. Null when no show raised the plays.
 */
async function afterglow(
  userId: Types.ObjectId,
  events: ConcertEvent[],
  now: Date,
): Promise<Afterglow | null> {
  let best: (Omit<Afterglow, "imageUrl"> & { lift: number }) | null = null;
  for (const e of events) {
    const day = new Date(`${e.date}T00:00:00Z`).getTime();
    const afterEnd = new Date(day + (1 + AFTERGLOW_DAYS) * DAY_MS);
    if (afterEnd > now) continue;
    const fav = await billFavourite(userId, e);
    if (!fav) continue;
    const [before, after] = await Promise.all([
      playsBetween(
        userId,
        fav.id,
        new Date(day - AFTERGLOW_DAYS * DAY_MS),
        new Date(day),
      ),
      playsBetween(userId, fav.id, new Date(day + DAY_MS), afterEnd),
    ]);
    const lift = after - before;
    // Events are in date order, so a tie keeps the earlier show
    if (lift > 0 && (!best || lift > best.lift)) {
      best = { id: fav.id, name: fav.name, date: e.date, before, after, lift };
    }
  }
  if (!best) return null;
  const { lift: _, ...rest } = best;
  const artist = await ArtistModel.findOne({ id: best.id })
    .select({ images: 1 })
    .lean();
  return { ...rest, imageUrl: pickImage(artist?.images) };
}

/** The user's concerts of the year, or null without any. */
export async function wrappedConcerts(
  user: User,
  year: number,
  now = new Date(),
): Promise<WrappedConcerts | null> {
  const userId = user._id as Types.ObjectId;
  const events = (await completedConcerts(userId))
    .map((c) => c.event)
    .filter((e) => e.date.startsWith(`${year}-`))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (events.length === 0) return null;
  return {
    shows: events.length,
    acts: new Set(events.flatMap(acts)).size,
    songsHeard: events.reduce((n, e) => n + heardSongs(e).length, 0),
    mostSeen: mostSeen(events),
    afterglow: await afterglow(userId, events, now),
  };
}
