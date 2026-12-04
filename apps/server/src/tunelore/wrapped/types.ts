import type { WrappedAlbum, WrappedArtistCard } from "./albumsArtists";
import type { WrappedGenres } from "./queries";
import type { SongFact } from "./songFacts";
import type { VibeId } from "./vibe";

/** Bump when WrappedData or its computation changes; old cache entries are rebuilt. */
export const WRAPPED_DATA_VERSION = 4;

export class NoPlaysError extends Error {
  constructor() {
    super("Tunelore wrapped: no plays in this year");
  }
}

/** The concerts the user went to in the year. */
export interface WrappedConcerts {
  shows: number;
  /** Distinct acts across the shows. */
  acts: number;
  /** Songs played live, from setlists of the shows themselves. */
  songsHeard: number;
  /** The act seen most often; null when no act was seen twice. */
  mostSeen: { name: string; shows: number } | null;
  /** The show after which the user played its act most more than before. */
  afterglow: {
    id: string;
    name: string;
    imageUrl: string | null;
    /** YYYY-MM-DD */
    date: string;
    /** Plays in the 30 days before the show day. */
    before: number;
    /** Plays in the 30 days after the show day. */
    after: number;
  } | null;
}

/** One user's year in music, as sent to the client. Dates are ISO strings. */
export interface WrappedData extends WrappedYear {
  /** Null without concerts in the year. */
  concerts: WrappedConcerts | null;
}

/** The part of WrappedData built from plays and cached in `tl_wrapped`. */
export interface WrappedYear {
  year: number;
  /** The current year, counted until now. */
  partial: boolean;
  start: string;
  end: string;
  /** The year of the user's first play: every artist is "new" in it. */
  firstYear: boolean;
  totalMs: number;
  totalPlays: number;
  /** 12 values, January first. */
  monthMs: number[];
  previousYearMs: number | null;
  topArtists: {
    id: string;
    name: string;
    imageUrl: string | null;
    plays: number;
    ms: number;
  }[];
  /** 1–12. */
  topArtistPeakMonth: number;
  topSongs: {
    id: string;
    name: string;
    artistName: string;
    imageUrl: string | null;
    plays: number;
    ms: number;
  }[];
  /** The earliest play of the year. */
  firstSong: {
    id: string;
    name: string;
    artistName: string;
    imageUrl: string | null;
    playedAt: string;
    /** Wall time in the user's timezone, "YYYY-MM-DD HH:mm". */
    local: string;
  } | null;
  /** Null without a usable release year. */
  musicalAge: { age: number; previousAge: number | null } | null;
  genres: WrappedGenres | null;
  /** Facts about the first three top songs. */
  songFacts: { id: string; fact: SongFact }[];
  distinctSongs: number;
  distinctAlbums: number;
  topAlbums: WrappedAlbum[];
  /** One card per top artist with plays. */
  artistCards: (Omit<WrappedArtistCard, "firstPlayedAt"> & {
    firstPlayedAt: string;
  })[];
  vibe: VibeId | null;
  /** 24 values, local hours. */
  hourMs: number[];
  peakHour: number;
  /** Share of plays from 20:00 to 03:59, 0–1. */
  lateShare: number;
  distinctArtists: number;
  newArtists: number | null;
  bestNewFind: {
    id: string;
    name: string;
    imageUrl: string | null;
    firstPlayedAt: string;
    plays: number;
  } | null;
  era: {
    decades: { label: string; share: number }[];
    averageYear: number;
    shareThisYear: number;
  } | null;
}
