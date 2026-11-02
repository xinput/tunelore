/**
 * "Setlist forecast" for the share card: what the act on the bill the user
 * played most has been playing lately, from its recent setlist.fm setlists,
 * and how many of those songs the user knows from their own plays.
 */
import type { Types } from "mongoose";

import { InfosModel, TrackModel } from "../../database/Models";
import { billFavourite } from "./fan";
import { nameKey, songKey } from "./live";
import { getSetlistfmClient, parseSetlist, toIsoDate } from "./setlistfm";
import type { ConcertEvent } from "./types";

/** Fewer recent shows than this make no forecast. */
export const MIN_SHOWS = 5;
const MAX_SHOWS = 10;
/** A show that lists fewer songs is a partial setlist. */
const MIN_SONGS = 5;
const RECENT_DAYS = 365;
const TOP_SONGS = 3;
const CACHE_MS = 24 * 60 * 60 * 1000;

export type Forecast = {
  artist: string;
  /** Recent shows the forecast counts. */
  shows: number;
  /** The song with the best odds that the user played most. */
  headline: { name: string; played: number };
  top: { name: string; played: number }[];
  /** Typical number of songs in a show. */
  setLength: number;
  /** Songs of a typical set the user has played. */
  known: number;
};

export type ShowSongs = string[];

/** Counts the songs of recent shows; null with too few shows. */
export function buildForecast(
  artist: string,
  shows: ShowSongs[],
  userSongs: Map<string, number>,
): Forecast | null {
  if (shows.length < MIN_SHOWS) return null;
  const songs = new Map<
    string,
    { name: string; played: number; position: number }
  >();
  for (const show of shows) {
    const seen = new Set<string>();
    show.forEach((name, i) => {
      const key = songKey(name);
      if (!key || seen.has(key)) return;
      seen.add(key);
      const song = songs.get(key) ?? { name, played: 0, position: 0 };
      song.played += 1;
      song.position += i / show.length;
      songs.set(key, song);
    });
  }
  const ranked = [...songs.entries()]
    .map(([key, s]) => ({ key, ...s, position: s.position / s.played }))
    .sort((a, b) => b.played - a.played || a.position - b.position);
  if (ranked.length === 0) return null;

  const lengths = shows.map((s) => s.length).sort((a, b) => a - b);
  const setLength = lengths[Math.floor(lengths.length / 2)]!;
  const typical = ranked.slice(0, setLength);
  const regulars = ranked.filter((s) => s.played * 2 >= shows.length);
  const favourite = [...regulars].sort(
    (a, b) => (userSongs.get(b.key) ?? 0) - (userSongs.get(a.key) ?? 0),
  )[0];
  const headline =
    favourite && (userSongs.get(favourite.key) ?? 0) > 0
      ? favourite
      : ranked[0]!;

  return {
    artist,
    shows: shows.length,
    headline: { name: headline.name, played: headline.played },
    top: ranked
      .slice(0, TOP_SONGS)
      .map((s) => ({ name: s.name, played: s.played })),
    setLength,
    known: typical.filter((s) => userSongs.has(s.key)).length,
  };
}

const showsCache = new Map<string, { at: number; shows: ShowSongs[] }>();

/** The act's recent shows before the date, newest first, as song lists. */
async function recentShows(
  artist: string,
  mbid: string | null,
  before: string,
): Promise<ShowSongs[] | null> {
  const client = getSetlistfmClient();
  if (!client) return null;
  const id = mbid || (await client.resolveArtist(artist))?.mbid;
  if (!id) return null;
  const cached = showsCache.get(id);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.shows;

  const since = new Date(Date.now() - RECENT_DAYS * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const { setlists } = await client.searchSetlists({ artistMbid: id });
  const shows = setlists
    .filter((raw) => {
      const date = toIsoDate(raw.eventDate);
      return date >= since && date < before;
    })
    .map((raw) =>
      parseSetlist(raw)
        .sets.flatMap((set) => set.songs)
        .filter((song) => !song.tape && song.name)
        .map((song) => song.name),
    )
    .filter((show) => show.length >= MIN_SONGS)
    .slice(0, MAX_SHOWS);
  showsCache.set(id, { at: Date.now(), shows });
  return shows;
}

/** The user's plays of the artist's tracks, by song key. */
async function songsPlayed(
  userId: Types.ObjectId,
  artistId: string,
): Promise<Map<string, number>> {
  const counts: { _id: string; plays: number }[] = await InfosModel.aggregate([
    { $match: { owner: userId, primaryArtistId: artistId } },
    { $group: { _id: "$id", plays: { $sum: 1 } } },
  ]);
  const tracks = await TrackModel.find(
    { id: { $in: counts.map((c) => c._id) } },
    { id: 1, name: 1 },
  );
  const names = new Map(tracks.map((t) => [t.id, t.name]));
  const songs = new Map<string, number>();
  for (const c of counts) {
    const name = names.get(c._id);
    if (!name) continue;
    const key = songKey(name);
    songs.set(key, (songs.get(key) ?? 0) + c.plays);
  }
  return songs;
}

export async function forecast(
  userId: Types.ObjectId,
  event: Pick<ConcertEvent, "artists" | "date">,
): Promise<Forecast | null> {
  const fav = await billFavourite(userId, event);
  if (!fav) return null;
  const mbid =
    event.artists.find((a) => nameKey(a.name) === nameKey(fav.name))?.mbid ??
    null;
  const shows = await recentShows(fav.name, mbid, event.date.slice(0, 10));
  if (!shows) return null;
  return buildForecast(fav.name, shows, await songsPlayed(userId, fav.id));
}
