import type { Types } from "mongoose";

import { logger } from "../tools/logger";
import {
  AlertModel,
  type AlertKind,
  type Release,
  type TlEvent,
} from "./models";
import { getSettings, setBaseline } from "./settings";

export type Notifier = (
  userId: Types.ObjectId,
  kind: AlertKind,
  items: (Release | TlEvent)[],
) => Promise<void>;

const DUPLICATE_KEY = 11000;

type WriteErrorLike = { code?: number; err?: { code?: number } };

/**
 * Matches by name rather than instanceof: mongoose may bundle its own copy of
 * the mongodb driver, so the class identity is not reliable.
 */
function isOnlyDuplicateKeys(e: unknown): boolean {
  if (!(e instanceof Error) || e.name !== "MongoBulkWriteError") {
    return false;
  }
  const raw = (e as { writeErrors?: WriteErrorLike | WriteErrorLike[] })
    .writeErrors;
  const errors = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return (
    errors.length > 0 &&
    errors.every((w) => (w.code ?? w.err?.code) === DUPLICATE_KEY)
  );
}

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
): Promise<{ baseline: boolean; sent: number }> {
  const known = await AlertModel.find({
    userId,
    kind,
    itemId: { $in: items.map((i) => i.id) },
  }).lean();
  const knownIds = new Set(known.map((a) => a.itemId));
  const fresh = items.filter((i) => !knownIds.has(i.id));

  const settings = await getSettings(userId);
  const key = kind === "release" ? "releases" : "events";

  if (settings.baselineAt[key] === null) {
    await writeLedger(userId, kind, fresh, "baseline", now);
    await setBaseline(userId, kind, now);
    return { baseline: true, sent: 0 };
  }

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
