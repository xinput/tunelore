/**
 * Attach setlist.fm setlists to concerts after the show, nightly for due
 * events and on demand. Normal shows are matched by an act + date + city and
 * then read by venue; festivals are collected by city + date (the user can
 * hide unrelated stages). Ported from Medialore `app/concerts/sync.py`.
 */
import { logger } from "../../tools/logger";
import { ConcertEventModel, ConcertModel } from "../models";
import { serverTimezone } from "./env";
import {
  getSetlistfmClient,
  isStageName,
  parseLastUpdated,
  parseSetlist,
  toIsoDate,
  type SetlistfmClient,
  type SfmSetlist,
} from "./setlistfm";
import { lastDay, localDate } from "./snapshot";
import type { ConcertEvent, ParsedSetlist } from "./types";

/** Days after the last day on which setlist.fm is checked again. */
export const CHECK_OFFSETS = [1, 3, 7, 14, 30];
const REFRESH_GAP_MS = 5 * 60 * 1000;

function addDays(isoDate: string, count: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
}

/** True when a check day has passed that has not been checked yet. */
export function isDue(
  e: Pick<ConcertEvent, "date" | "endDate" | "setlistsCheckedAt">,
  today: string,
  tz: string,
): boolean {
  const passed = CHECK_OFFSETS.map((o) => addDays(lastDay(e), o)).filter(
    (d) => d <= today,
  );
  if (passed.length === 0) return false;
  if (!e.setlistsCheckedAt) return true;
  return localDate(e.setlistsCheckedAt, tz) < passed[passed.length - 1]!;
}

function days(e: ConcertEvent): string[] {
  const out: string[] = [];
  for (let d = e.date; d <= lastDay(e); d = addDays(d, 1)) out.push(d);
  return out;
}

/** Keyed setlists; an act on a second day gets "Name · YYYY-MM-DD". */
function keyed(raws: SfmSetlist[]): [string, SfmSetlist, ParsedSetlist][] {
  const firstDate = new Map<string, string>();
  return [...raws]
    .sort((a, b) =>
      toIsoDate(a.eventDate).localeCompare(toIsoDate(b.eventDate)),
    )
    .map((raw) => {
      const parsed = parseSetlist(raw);
      const name = raw.artist.name;
      if (!firstDate.has(name)) firstDate.set(name, parsed.date);
      const key =
        firstDate.get(name) === parsed.date ? name : `${name} · ${parsed.date}`;
      return [key, raw, parsed];
    });
}

/** Merge new setlists into the event; true when anything changed. */
function merge(e: ConcertEvent, raws: SfmSetlist[]): boolean {
  let changed = false;
  const names = new Set(e.artists.map((a) => a.name));
  for (const [key, raw, parsed] of keyed(raws)) {
    if (e.hiddenVenues.includes(parsed.venue_id)) continue;
    const stored = e.setlists[key];
    if (!stored || parsed.last_updated > (stored.last_updated ?? "")) {
      e.setlists[key] = parsed;
      changed = true;
    }
    if (!names.has(raw.artist.name)) {
      names.add(raw.artist.name);
      e.artists.push({
        name: raw.artist.name,
        mbid: raw.artist.mbid ?? "",
        headliner: false,
      });
    }
    const newest = parseLastUpdated(parsed.last_updated);
    if (newest && (!e.setlistsLastUpdated || newest > e.setlistsLastUpdated)) {
      e.setlistsLastUpdated = newest;
    }
  }
  return changed;
}

/** Venue data of the matched setlist; returns the city to search festivals in. */
function applyVenue(e: ConcertEvent, raw: SfmSetlist): string {
  const venue = raw.venue;
  const city = venue.city ?? {};
  e.setlistfmVenueId = venue.id ?? "";
  if (!e.country) e.country = city.country?.code ?? "";
  if (e.lat === null && city.coords?.lat !== undefined) {
    e.lat = city.coords.lat;
    e.lon = city.coords.long ?? null;
  }
  if (isStageName(venue.name)) e.isFestival = true;
  return city.name || e.city;
}

async function collect(client: SetlistfmClient, e: ConcertEvent, city: string) {
  // A festival named by hand sits at one venue; the city has other shows that day
  if (e.isFestival && !e.originalTitle) {
    const raws: SfmSetlist[] = [];
    for (const day of days(e))
      raws.push(...(await client.festivalDay(city, day)));
    return raws;
  }
  if (e.setlistfmVenueId) return client.venueDay(e.setlistfmVenueId, e.date);
  return [];
}

/**
 * Fetch setlists for one event. A provider error changes nothing, so the
 * event is checked again on the next run.
 */
export async function syncEvent(
  event: ConcertEvent,
  now: Date,
): Promise<"updated" | "unchanged" | "error"> {
  const client = getSetlistfmClient();
  if (!client) return "error";
  const e: ConcertEvent = structuredClone(event);
  let changed: boolean;
  try {
    let city = e.city.split("/")[0] ?? e.city;
    if (!e.setlistfmVenueId) {
      for (const artist of e.artists) {
        const found = await client.findEvent(artist.name, e.date, e.city);
        if (found[0]) {
          city = applyVenue(e, found[0]);
          break;
        }
      }
    }
    changed = merge(e, await collect(client, e, city));
  } catch (err) {
    logger.warn(`[tunelore] Setlist sync failed for ${e.key}`, err);
    return "error";
  }
  await ConcertEventModel.updateOne(
    { key: e.key },
    {
      $set: {
        setlists: e.setlists,
        artists: e.artists,
        setlistfmVenueId: e.setlistfmVenueId,
        country: e.country,
        lat: e.lat,
        lon: e.lon,
        isFestival: e.isFestival,
        setlistsLastUpdated: e.setlistsLastUpdated,
        setlistsCheckedAt: now,
      },
    },
  );
  return changed ? "updated" : "unchanged";
}

/** Nightly: every due event someone plans to attend or attended. */
export async function runSetlistSync(
  now = new Date(),
): Promise<{ checked: number; updated: number; errors: number }> {
  const result = { checked: 0, updated: 0, errors: 0 };
  if (!getSetlistfmClient()) return result;
  const tz = serverTimezone();
  const today = localDate(now, tz);
  const keys = await ConcertModel.distinct("eventKey", {
    status: { $in: ["planning", "completed"] },
  });
  const events = await ConcertEventModel.find({
    key: { $in: keys },
    date: { $lte: today },
  }).lean<ConcertEvent[]>();
  for (const e of events) {
    if (!isDue(e, today, tz)) continue;
    result.checked++;
    const r = await syncEvent(e, now);
    if (r === "updated") result.updated++;
    if (r === "error") result.errors++;
  }
  return result;
}

/** "Refresh setlist" on the detail page, at most once per 5 minutes. */
export async function refreshSetlists(
  key: string,
  now: Date,
): Promise<"updated" | "unchanged" | "too-soon" | "error" | "disabled"> {
  if (!getSetlistfmClient()) return "disabled";
  const e = await ConcertEventModel.findOne({ key }).lean<ConcertEvent>();
  if (!e) return "error";
  if (
    e.setlistsCheckedAt &&
    now.getTime() - e.setlistsCheckedAt.getTime() < REFRESH_GAP_MS
  ) {
    return "too-soon";
  }
  return syncEvent(e, now);
}

/**
 * A festival stage tracked from Past search: mark the event as a festival and
 * pull in the other stages of the day.
 */
export async function promoteFestival(key: string, now: Date): Promise<void> {
  const e = await ConcertEventModel.findOne({ key }).lean<ConcertEvent>();
  if (
    !e ||
    e.source !== "setlistfm" ||
    e.isFestival ||
    !isStageName(e.venueName)
  )
    return;
  await ConcertEventModel.updateOne({ key }, { $set: { isFestival: true } });
  await syncEvent({ ...e, isFestival: true }, now);
}
