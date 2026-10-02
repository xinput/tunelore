import type { Types } from "mongoose";

import { EventModel, HiddenEventModel, type HiddenEvent } from "./models";

/** Hide stored events for one user ("not this artist"). Returns how many were newly hidden. */
export async function hideEvents(
  userId: Types.ObjectId,
  eventIds: string[],
): Promise<number> {
  const events = await EventModel.find({ id: { $in: [...new Set(eventIds)] } })
    .select({ id: 1, artistName: 1, eventName: 1, datetime: 1 })
    .lean();
  if (events.length === 0) return 0;
  const res = await HiddenEventModel.bulkWrite(
    events.map((e) => ({
      updateOne: {
        filter: { userId, eventId: e.id },
        update: {
          $setOnInsert: {
            userId,
            eventId: e.id,
            artistName: e.artistName,
            eventName: e.eventName ?? "",
            datetime: e.datetime,
            at: new Date(),
          },
        },
        upsert: true,
      },
    })),
  );
  return res.upsertedCount;
}

/** Show hidden events again. Returns how many were restored. */
export async function unhideEvents(
  userId: Types.ObjectId,
  eventIds: string[],
): Promise<number> {
  const res = await HiddenEventModel.deleteMany({
    userId,
    eventId: { $in: eventIds },
  });
  return res.deletedCount;
}

/** Upcoming hidden events, soonest first. Hidden entries for past concerts are deleted. */
export async function listHiddenEvents(
  userId: Types.ObjectId,
  now = new Date(),
): Promise<Omit<HiddenEvent, "userId">[]> {
  const day = now.toISOString().slice(0, 10);
  await HiddenEventModel.deleteMany({ userId, datetime: { $lt: day } });
  return HiddenEventModel.find({ userId })
    .select({ _id: 0, __v: 0, userId: 0 })
    .sort({ datetime: 1 })
    .lean();
}

export async function hiddenEventIds(
  userId: Types.ObjectId,
): Promise<Set<string>> {
  const rows = await HiddenEventModel.find({ userId })
    .select({ eventId: 1 })
    .lean();
  return new Set(rows.map((r) => r.eventId));
}
