/**
 * How long each play actually ran (`msPlayed` on infos). Stats sum it
 * instead of the track length, so a track skipped after 40 seconds counts 40
 * seconds, like Spotify's own numbers.
 *
 * Spotify's export carries the real value (`ms_played`); imported plays store
 * it with `msPlayedExact`. The recently-played API does not, so a polled play
 * is estimated: its `played_at` is when it stopped (the export's `ts`/`endTime`
 * means the same, which is why imports dedupe against polled plays), so it
 * can have run at most from the previous play's end to its own end. The
 * estimate is that gap, at most the track length (a longer gap is a pause or
 * a break) and at least 30 s (Spotify only reports plays of 30 s and more).
 *
 * An estimate depends on the play before it, so storing plays re-estimates
 * their range plus the play right after it.
 */
import { Types } from "mongoose";

import { InfosModel } from "../database/Models";
import { logger } from "../tools/logger";

/** Spotify reports a play only after 30 s. */
export const MIN_PLAYED_MS = 30_000;
const WRITE_BATCH = 1000;

/** The estimated played time of a play that ended `gapMs` after the one before it. */
export function estimatePlayedMs(
  durationMs: number,
  gapMs: number | null,
): number {
  if (gapMs === null) {
    return durationMs;
  }
  return Math.min(durationMs, Math.max(gapMs, MIN_PLAYED_MS));
}

type Row = {
  _id: Types.ObjectId;
  played_at: Date;
  durationMs: number;
  msPlayed?: number;
  msPlayedExact?: boolean;
};

/**
 * Re-estimates the plays of `owner` from `from` to `to` (both included) and
 * the first play after `to`. Exact (imported) values are kept. Returns how
 * many plays changed.
 */
export async function estimatePlayedRange(
  owner: Types.ObjectId | string,
  from: Date,
  to: Date,
): Promise<number> {
  const ownerId = new Types.ObjectId(owner.toString());
  const [before, after] = await Promise.all([
    InfosModel.findOne({ owner: ownerId, played_at: { $lt: from } })
      .sort({ played_at: -1 })
      .select({ played_at: 1 })
      .lean(),
    InfosModel.findOne({ owner: ownerId, played_at: { $gt: to } })
      .sort({ played_at: 1 })
      .select({ played_at: 1 })
      .lean(),
  ]);
  const rows: Row[] = await InfosModel.find({
    owner: ownerId,
    played_at: { $gte: from, $lte: after?.played_at ?? to },
  })
    .sort({ played_at: 1, _id: 1 })
    .select({ played_at: 1, durationMs: 1, msPlayed: 1, msPlayedExact: 1 })
    .lean();
  return writeEstimates(rows, before?.played_at ?? null);
}

/** New plays further apart than this are re-estimated in separate ranges. */
const CLUSTER_GAP_MS = 6 * 60 * 60 * 1000;

/**
 * Re-estimates around new plays of `owner`: each play and the play right
 * after it. Plays close together share one range; plays far apart (e.g. the
 * plays of one track over years) do not re-estimate everything between them.
 * Returns how many plays changed.
 */
export async function estimatePlayedAround(
  owner: Types.ObjectId | string,
  playedAt: Date[],
): Promise<number> {
  const times = playedAt.map((d) => d.getTime()).sort((a, b) => a - b);
  let changed = 0;
  let start = 0;
  for (let i = 0; i < times.length; i += 1) {
    const next = times[i + 1];
    if (next !== undefined && next - times[i]! <= CLUSTER_GAP_MS) continue;
    changed += await estimatePlayedRange(
      owner,
      new Date(times[start]!),
      new Date(times[i]!),
    );
    start = i + 1;
  }
  return changed;
}

async function writeEstimates(
  rows: Row[],
  previous: Date | null,
): Promise<number> {
  const ops = [];
  let prev = previous;
  let changed = 0;
  for (const r of rows) {
    const gap = prev ? r.played_at.getTime() - prev.getTime() : null;
    prev = r.played_at;
    if (r.msPlayedExact) continue;
    const ms = estimatePlayedMs(r.durationMs ?? 0, gap);
    if (r.msPlayed === ms) continue;
    ops.push({
      updateOne: { filter: { _id: r._id }, update: { $set: { msPlayed: ms } } },
    });
    if (ops.length >= WRITE_BATCH) {
      changed += (await InfosModel.bulkWrite(ops.splice(0))).modifiedCount;
    }
  }
  if (ops.length > 0) {
    changed += (await InfosModel.bulkWrite(ops)).modifiedCount;
  }
  return changed;
}

/**
 * Estimates every play without `msPlayed`, owner by owner. Runs at startup;
 * a no-op once every play has one. Returns how many plays changed.
 */
export async function backfillPlayedMs(): Promise<number> {
  const owners: Types.ObjectId[] = await InfosModel.distinct("owner", {
    msPlayed: { $exists: false },
  });
  let changed = 0;
  for (const owner of owners) {
    const rows: Row[] = await InfosModel.find({ owner })
      .sort({ played_at: 1, _id: 1 })
      .select({ played_at: 1, durationMs: 1, msPlayed: 1, msPlayedExact: 1 })
      .lean();
    changed += await writeEstimates(rows, null);
    logger.info(`Tunelore: estimated played time of ${owner.toString()}`);
  }
  return changed;
}
