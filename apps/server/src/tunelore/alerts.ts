import type { Types } from "mongoose";

import { logger } from "../tools/logger";
import { isOnlyDuplicateKeys } from "../tools/mongoErrors";
import {
  AlertModel,
  type AlertKind,
  type Release,
  type TlEvent,
} from "./models";
import { getSettings, setBaseline } from "./settings";

/** Throws when nothing could be delivered, so the items are sent again. */
export type Notifier = (
  userId: Types.ObjectId,
  kind: AlertKind,
  items: (Release | TlEvent)[],
) => Promise<void>;

async function writeLedger(
  userId: Types.ObjectId,
  kind: AlertKind,
  items: (Release | TlEvent)[],
  status: "notified" | "baseline",
  at: Date,
): Promise<void> {
  if (items.length === 0) {
    return;
  }
  try {
    await AlertModel.insertMany(
      items.map((item) => ({ userId, kind, itemId: item.id, status, at })),
      { ordered: false },
    );
  } catch (e) {
    if (!isOnlyDuplicateKeys(e)) {
      throw e;
    }
  }
}

export async function deliverNew(
  userId: Types.ObjectId,
  kind: AlertKind,
  items: (Release | TlEvent)[],
  notifier: Notifier,
  now = new Date(),
  /** New to the user but too old to alert; recorded as known. */
  tooOld: (item: Release | TlEvent) => boolean = () => false,
): Promise<{ baseline: boolean; sent: number }> {
  const known = await AlertModel.find({
    userId,
    kind,
    itemId: { $in: items.map((i) => i.id) },
  }).lean();
  const knownIds = new Set(known.map((a) => a.itemId));
  const unknown = items.filter((i) => !knownIds.has(i.id));

  const settings = await getSettings(userId);
  const key = kind === "release" ? "releases" : "events";

  if (settings.baselineAt[key] === null) {
    await writeLedger(userId, kind, unknown, "baseline", now);
    await setBaseline(userId, kind, now);
    return { baseline: true, sent: 0 };
  }
  await writeLedger(userId, kind, unknown.filter(tooOld), "baseline", now);
  const fresh = unknown.filter((i) => !tooOld(i));

  let sent = 0;
  if (settings.notify[key] && fresh.length > 0) {
    try {
      await notifier(userId, kind, fresh);
      sent = fresh.length;
    } catch (e) {
      // Not recorded, so the next sync sends them again.
      logger.error(`Tunelore: ${kind} notifier failed for ${userId}`, e);
      return { baseline: false, sent: 0 };
    }
  }
  await writeLedger(userId, kind, fresh, "notified", now);
  return { baseline: false, sent };
}
