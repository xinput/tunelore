/**
 * Keep tracked upcoming Eventim concerts current from the discovery sync
 * (replaces Medialore's weekly Eventim refresh). A clean search that drops a
 * show marks it "Not on Eventim anymore"; a failed or skipped sync changes
 * nothing.
 */
import { ConcertEventModel, ConcertModel, type TlEvent } from "../models";
import { eventimProductId } from "./snapshot";

const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/**
 * `found`: events the sync stored; `dropped`: ids of Eventim rows a clean
 * search no longer returned (the sync deletes them).
 */
export async function applyDiscovery(
  found: TlEvent[],
  dropped: string[],
  now: Date,
): Promise<{ updated: number; delisted: number }> {
  const result = { updated: 0, delisted: 0 };
  const today = now.toISOString().slice(0, 10);
  const byProduct = new Map<string, TlEvent>();
  for (const e of found) {
    const pid = e.provider === "eventim" ? eventimProductId(e.id) : null;
    if (pid && !byProduct.has(pid)) byProduct.set(pid, e);
  }
  const droppedProducts = new Set(
    dropped.map(eventimProductId).filter((p): p is string => p !== null),
  );
  const keys = [...byProduct.keys(), ...droppedProducts].map(
    (p) => `eventim:${p}`,
  );
  if (keys.length === 0) return result;
  const trackedKeys = new Set<string>(
    await ConcertModel.distinct("eventKey", { eventKey: { $in: keys } }),
  );
  const events = await ConcertEventModel.find({
    key: { $in: [...trackedKeys] },
    $or: [{ date: { $gte: today } }, { endDate: { $gte: today } }],
  }).lean();

  for (const e of events) {
    const fresh = byProduct.get(e.sourceId);
    if (fresh) {
      const r = await ConcertEventModel.updateOne(
        { key: e.key },
        {
          $set: {
            date: fresh.datetime.slice(0, 10),
            time: DATETIME_RE.test(fresh.datetime)
              ? fresh.datetime.slice(11, 16)
              : null,
            venueName: fresh.venueName ?? e.venueName,
            city: fresh.venueCity ?? e.city,
            lat: fresh.venueLat,
            lon: fresh.venueLon,
            eventimListed: true,
          },
        },
      );
      if (r.modifiedCount > 0) result.updated++;
    } else if (droppedProducts.has(e.sourceId) && e.eventimListed) {
      await ConcertEventModel.updateOne(
        { key: e.key },
        { $set: { eventimListed: false } },
      );
      result.delisted++;
    }
  }
  return result;
}
