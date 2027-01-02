/**
 * Concerts seen live, joined to the Spotify library by name: setlists and
 * lineups only carry names, so "Seen live" on artist and song pages and the
 * links in the concert stats match names, ignoring case and accents.
 */
import type { Types } from "mongoose";

import { ArtistModel, TrackModel } from "../../database/Models";
import { acts, actName, completedConcerts, type ConcertStats } from "./stats";
import { posterUrl } from "./store";
import type { ConcertEvent } from "./types";

export type LiveConcert = {
  key: string;
  title: string;
  date: string;
  venueName: string;
  city: string;
  posterUrl: string | null;
  /** Out of 10. */
  score: number | null;
  /** Where the song came in the show: "Opener", "Encore", "Song 4 of 17". */
  slot?: string;
};

/**
 * "Beyoncé", "BEYONCE" and "beyonce!" are one name. Letters of every script
 * count, and a name of symbols only ("!!!") stands for itself: an empty key
 * would make all such names the same.
 */
export function nameKey(name: string): string {
  const key = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .trim();
  return key || name.trim().toLowerCase();
}

/** A song name without Spotify's " - Remastered 2021" or "(feat. X)". */
export function songKey(name: string): string {
  const plain = name.replace(/\s+-\s+.*$/, "").replace(/\s*[([].*?[)\]]/g, "");
  return nameKey(plain) || nameKey(name);
}

function liveConcert(
  event: ConcertEvent,
  score: number | null,
  slot?: string,
): LiveConcert {
  return {
    key: event.key,
    title: event.title,
    date: event.date,
    venueName: event.venueName,
    city: event.city,
    posterUrl: posterUrl(event),
    score,
    ...(slot ? { slot } : {}),
  };
}

const newestFirst = (a: LiveConcert, b: LiveConcert) =>
  b.date.localeCompare(a.date);

/**
 * The act's setlists in a concert (a festival act can have two days).
 * Probable setlists are from another show, so they are left out.
 */
function setlistsOf(event: ConcertEvent, artist: string) {
  return Object.entries(event.setlists ?? {})
    .filter(([key, s]) => !s.probable && nameKey(actName(key)) === artist)
    .map(([, s]) => s);
}

/** The completed concerts where this artist played. */
export async function liveForArtist(
  userId: Types.ObjectId,
  artistName: string,
): Promise<{ count: number; songsHeard: number; concerts: LiveConcert[] }> {
  const artist = nameKey(artistName);
  let songsHeard = 0;
  const concerts: LiveConcert[] = [];
  for (const { event, score } of await completedConcerts(userId)) {
    const names = [...acts(event), ...event.artists.map((a) => a.name)];
    if (!names.some((n) => nameKey(n) === artist)) continue;
    concerts.push(liveConcert(event, score));
    for (const s of setlistsOf(event, artist)) {
      for (const set of s.sets ?? []) {
        songsHeard += (set.songs ?? []).filter((x) => x.name && !x.tape).length;
      }
    }
  }
  return {
    count: concerts.length,
    songsHeard,
    concerts: concerts.sort(newestFirst),
  };
}

/** The completed concerts where one of the artists played this song. */
export async function liveForSong(
  userId: Types.ObjectId,
  songName: string,
  artistNames: string[],
): Promise<{ count: number; concerts: LiveConcert[] }> {
  const song = songKey(songName);
  const artists = artistNames.map(nameKey);
  const concerts: LiveConcert[] = [];
  for (const { event, score } of await completedConcerts(userId)) {
    const slot = artists
      .flatMap((a) => setlistsOf(event, a))
      .map((s) => {
        const played = (s.sets ?? []).flatMap((set) =>
          (set.songs ?? [])
            .filter((x) => x.name && !x.tape)
            .map((x) => ({ key: songKey(x.name), encore: set.encore > 0 })),
        );
        const i = played.findIndex((p) => p.key === song);
        if (i < 0) return null;
        if (played[i]!.encore) return "Encore";
        return i === 0 ? "Opener" : `Song ${i + 1} of ${played.length}`;
      })
      .find((x) => x !== null);
    if (slot) concerts.push(liveConcert(event, score, slot));
  }
  return { count: concerts.length, concerts: concerts.sort(newestFirst) };
}

type StatsLinks = Pick<ConcertStats, "topArtists" | "topSongs">;
export type LinkedStats = {
  topArtists: (ConcertStats["topArtists"][number] & {
    artistId: string | null;
  })[];
  topSongs: (ConcertStats["topSongs"][number] & {
    artistId: string | null;
    trackId: string | null;
  })[];
};

/** Case and accent blind: Mongo's strength-1 collation. */
const LOOSE = { locale: "en", strength: 1 } as const;

export type LinkedAct = {
  name: string;
  artistId: string | null;
  images: { url: string; width: number; height: number }[];
};

/** Links each act on a bill to its artist page in the library, by name. */
export async function linkLineup(names: string[]): Promise<LinkedAct[]> {
  const artists = await ArtistModel.find(
    { name: { $in: names } },
    { id: 1, name: 1, images: 1 },
  )
    .collation(LOOSE)
    .lean();
  return names.map((name) => {
    const artist = artists.find((a) => nameKey(a.name) === nameKey(name));
    return { name, artistId: artist?.id ?? null, images: artist?.images ?? [] };
  });
}

/** Adds the Spotify ids of the artists and songs in the library, by name. */
export async function linkStats(stats: StatsLinks): Promise<LinkedStats> {
  const artistNames = [
    ...new Set([
      ...stats.topArtists.map((a) => a.name),
      ...stats.topSongs.map((s) => s.artist),
    ]),
  ];
  const artists = await ArtistModel.find(
    { name: { $in: artistNames } },
    { id: 1, name: 1 },
  )
    .collation(LOOSE)
    .lean();
  const artistId = (name: string) =>
    artists.find((a) => nameKey(a.name) === nameKey(name))?.id ?? null;

  const tracks = await TrackModel.find(
    { name: { $in: stats.topSongs.map((s) => s.song) } },
    { id: 1, name: 1, artists: 1 },
  )
    .collation(LOOSE)
    .lean();

  return {
    topArtists: stats.topArtists.map((a) => ({
      ...a,
      artistId: artistId(a.name),
    })),
    topSongs: stats.topSongs.map((s) => {
      const aid = artistId(s.artist);
      const track = aid
        ? tracks.find(
            (t) =>
              songKey(t.name) === songKey(s.song) && t.artists.includes(aid),
          )
        : undefined;
      return { ...s, artistId: aid, trackId: track?.id ?? null };
    }),
  };
}
