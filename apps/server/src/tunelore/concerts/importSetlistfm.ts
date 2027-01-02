/**
 * Import the concerts a user marked as attended on setlist.fm. Ported from
 * Medialore `integrations/imports/setlistfm.py`.
 */
import type { Types } from "mongoose";

import { UserModel } from "../../database/Models";
import { logger } from "../../tools/logger";
import { ConcertEventModel, ConcertModel, SettingsModel } from "../models";
import { getSettings } from "../settings";
import { userTimezone } from "../wrapped/period";
import { serverTimezone } from "./env";
import {
  getSetlistfmClient,
  isStageName,
  sfmCityKey,
  type SfmSetlist,
} from "./setlistfm";
import { fromSetlistfmBill } from "./snapshot";
import { trackConcert } from "./store";
import { cityKey, venueKey } from "./text";
import type { ConcertEvent } from "./types";

/** 2000 attended setlists. */
const MAX_PAGES = 100;

export type AttendedImportResult = {
  imported: number;
  skipped: number;
  warnings: string[];
};

/** Group setlists into events; festival stages share city and date. */
function groups(
  raws: SfmSetlist[],
): { festival: boolean; raws: SfmSetlist[] }[] {
  const out = new Map<string, { festival: boolean; raws: SfmSetlist[] }>();
  for (const raw of raws) {
    const festival = isStageName(raw.venue?.name);
    const key = festival
      ? `city|${sfmCityKey(raw.venue?.city?.name)}|${raw.eventDate}`
      : `venue|${raw.venue?.id}|${raw.eventDate}`;
    const g = out.get(key) ?? { festival, raws: [] };
    g.raws.push(raw);
    out.set(key, g);
  }
  return [...out.values()];
}

export type Tracked = Pick<
  ConcertEvent,
  "key" | "venueName" | "city" | "isFestival"
>;

/**
 * Whether a tracked event on the same date and in the same city is the same
 * show. Different venues are different shows; a festival (stages differ),
 * an unnamed venue, or one venue name containing the other ("Underground"
 * vs "Underground Club") count as the same, so a show is rather skipped
 * with a warning than tracked twice.
 */
export function sameShow(a: Tracked, b: Tracked): boolean {
  if (a.isFestival || b.isFestival) return true;
  const [va] = venueKey(a.venueName, a.city);
  const [vb] = venueKey(b.venueName, b.city);
  return !va || !vb || va.includes(vb) || vb.includes(va);
}

/**
 * One completed concert per attended show. A show the user already tracks
 * under another id (same date, city and venue, see sameShow) is skipped
 * with a warning; one already imported is skipped silently.
 */
export async function importAttended(
  userId: Types.ObjectId,
  username: string,
  now: Date,
  tz: string,
): Promise<AttendedImportResult> {
  const client = getSetlistfmClient();
  if (!client)
    return {
      imported: 0,
      skipped: 0,
      warnings: ["setlist.fm is not configured"],
    };
  const result: AttendedImportResult = {
    imported: 0,
    skipped: 0,
    warnings: [],
  };

  const raws: SfmSetlist[] = [];
  for (let p = 1; p <= MAX_PAGES; p++) {
    const page = await client.userAttended(username, p);
    if (page.setlists.length === 0) {
      if (p === 1)
        result.warnings.push(`setlist.fm user ${username} not found`);
      break;
    }
    raws.push(...page.setlists);
    if (p * page.perPage >= page.total) break;
  }

  const keys = await ConcertModel.distinct("eventKey", { userId });
  const events = await ConcertEventModel.find(
    { key: { $in: keys } },
    { key: 1, date: 1, city: 1, venueName: 1, isFestival: 1 },
  ).lean();
  /** Tracked events by date and city. */
  const tracked = new Map<string, Tracked[]>();
  const add = (date: string, e: Tracked) => {
    const at = `${date}|${cityKey(e.city)}`;
    tracked.set(at, [...(tracked.get(at) ?? []), e]);
  };
  for (const e of events) add(e.date, e);

  for (const g of groups(raws)) {
    const snapshot = { ...fromSetlistfmBill(g.raws), isFestival: g.festival };
    const there =
      tracked.get(`${snapshot.date}|${cityKey(snapshot.city)}`) ?? [];
    if (there.some((e) => e.key === snapshot.key)) continue;
    if (there.some((e) => sameShow(e, snapshot))) {
      result.skipped++;
      result.warnings.push(
        `${snapshot.title} on ${snapshot.date}: already tracked`,
      );
      continue;
    }
    await trackConcert(userId, snapshot, now, tz);
    add(snapshot.date, snapshot);
    result.imported++;
  }
  await getSettings(userId); // creates the settings document when missing
  await SettingsModel.updateOne(
    { userId },
    { $set: { "concerts.setlistfmLastImportAt": now } },
  );
  return result;
}

/** Nightly: users with the setlist.fm import switched on. */
export async function runScheduledSetlistfmImports(
  now = new Date(),
): Promise<void> {
  const users = await SettingsModel.find(
    {
      "concerts.setlistfmAuto": true,
      "concerts.setlistfmUsername": { $ne: null },
    },
    { userId: 1 },
  ).lean();
  for (const { userId } of users) {
    const { concerts } = await getSettings(userId);
    if (!concerts.setlistfmUsername) continue;
    try {
      const user = await UserModel.findById(userId, { settings: 1 }).lean();
      const tz = user ? userTimezone(user) : serverTimezone();
      await importAttended(userId, concerts.setlistfmUsername, now, tz);
    } catch (e) {
      logger.warn(
        `[tunelore] setlist.fm import for ${String(userId)} failed`,
        e,
      );
    }
  }
}
