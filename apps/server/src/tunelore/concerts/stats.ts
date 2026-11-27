/** Statistics over the concerts a user attended. Ported from Medialore `app/concerts/stats.py`. */
import type { Types } from "mongoose";

import { ConcertEventModel, ConcertModel } from "../models";
import { cityKey, venueKey } from "./text";
import type { ConcertEvent } from "./types";

const TOP_N = 10;
/** Setlist key of an act's second festival day: "Name · YYYY-MM-DD". */
const DATED_KEY_SEPARATOR = " · ";

export type Ranked = { name: string; count: number };
export type ConcertStats = {
  count: number;
  perYear: { year: number; count: number }[];
  topArtists: Ranked[];
  topVenues: Ranked[];
  topCities: Ranked[];
  topSongs: { song: string; artist: string; count: number }[];
  songsHeard: number;
};

function inc(m: Map<string, number>, key: string, by = 1) {
  m.set(key, (m.get(key) ?? 0) + by);
}

/** The TOP_N entries, most first, ties by name. */
function top(m: Map<string, number>): Ranked[] {
  return [...m.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, TOP_N)
    .map(([name, count]) => ({ name, count }));
}

function shorter(a: string, b: string): boolean {
  return a.length < b.length || (a.length === b.length && a < b);
}

/**
 * Concerts per venue, merging spellings like "E-Werk" and "E-Werk Köln". Each
 * venue shows its shortest spelling; venues of the same name in different
 * cities get the city added: "E-Werk (Erlangen)".
 */
function venueCounts(events: ConcertEvent[]): Map<string, number> {
  const counts = new Map<string, number>();
  const labels = new Map<string, [string, string]>();
  for (const e of events) {
    if (!e.venueName) continue;
    const key = venueKey(e.venueName, e.city).join("|");
    inc(counts, key);
    const label = labels.get(key);
    if (!label || shorter(e.venueName, label[0]))
      labels.set(key, [e.venueName, e.city]);
  }
  const shared = new Map<string, number>();
  for (const [name] of labels.values()) inc(shared, name);
  const venues = new Map<string, number>();
  for (const [key, count] of counts) {
    const [name, city] = labels.get(key)!;
    inc(
      venues,
      (shared.get(name) ?? 0) > 1 && city ? `${name} (${city})` : name,
      count,
    );
  }
  return venues;
}

/** Concerts per city, merging exonyms ("Cologne" and "Köln") under the shortest spelling. */
function cityCounts(events: ConcertEvent[]): Map<string, number> {
  const counts = new Map<string, number>();
  const labels = new Map<string, string>();
  for (const e of events) {
    if (!e.city) continue;
    const key = cityKey(e.city);
    inc(counts, key);
    const label = labels.get(key);
    if (!label || shorter(e.city, label)) labels.set(key, e.city);
  }
  return new Map([...counts].map(([k, n]) => [labels.get(k)!, n]));
}

export function actName(setlistKey: string): string {
  return setlistKey.split(DATED_KEY_SEPARATOR)[0] ?? setlistKey;
}

/** The acts of a concert, each once. */
export function acts(e: ConcertEvent): string[] {
  const keys = Object.keys(e.setlists ?? {});
  return [
    ...new Set(
      keys.length > 0 ? keys.map(actName) : e.artists.map((a) => a.name),
    ),
  ];
}

/**
 * The songs played live at a concert, each with its act. Tapes are left out,
 * and so are probable setlists: they are from another show.
 */
export function heardSongs(e: ConcertEvent): { song: string; act: string }[] {
  const out: { song: string; act: string }[] = [];
  for (const [key, s] of Object.entries(e.setlists ?? {})) {
    if (s.probable) continue;
    for (const set of s.sets ?? []) {
      for (const song of set.songs ?? []) {
        if (song.name && !song.tape)
          out.push({ song: song.name, act: actName(key) });
      }
    }
  }
  return out;
}

/** The concerts the user went to, each with its entry, in entry order. */
export async function completedConcerts(
  userId: Types.ObjectId,
): Promise<{ event: ConcertEvent; score: number | null }[]> {
  const entries = await ConcertModel.find(
    { userId, status: "completed" },
    { eventKey: 1, score: 1 },
  ).lean();
  const byKey = new Map(
    (
      await ConcertEventModel.find({
        key: { $in: [...new Set(entries.map((e) => e.eventKey))] },
      }).lean<ConcertEvent[]>()
    ).map((e) => [e.key, e]),
  );
  return entries.flatMap((e) => {
    const event = byKey.get(e.eventKey);
    return event ? [{ event, score: e.score ?? null }] : [];
  });
}

/** Figures over the user's completed concerts, or null without any. */
export async function concertStats(
  userId: Types.ObjectId,
): Promise<ConcertStats | null> {
  const events = (await completedConcerts(userId)).map((c) => c.event);
  if (events.length === 0) return null;

  const years = new Map<string, number>();
  const artists = new Map<string, number>();
  const songs = new Map<string, number>();
  for (const e of events) {
    inc(years, e.date.slice(0, 4));
    for (const act of acts(e)) inc(artists, act);
    for (const { song, act } of heardSongs(e))
      inc(songs, JSON.stringify([song, act]));
  }
  const rankedSongs = [...songs.entries()].sort(
    (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
  );
  return {
    count: events.length,
    perYear: [...years.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([year, count]) => ({ year: Number(year), count })),
    topArtists: top(artists),
    topVenues: top(venueCounts(events)),
    topCities: top(cityCounts(events)),
    topSongs: rankedSongs.slice(0, TOP_N).map(([k, count]) => {
      const [song, artist] = JSON.parse(k) as [string, string];
      return { song, artist, count };
    }),
    songsHeard: [...songs.values()].reduce((a, b) => a + b, 0),
  };
}
