/** Bump when WrappedData or its computation changes; old cache entries are rebuilt. */
export const WRAPPED_DATA_VERSION = 1;

export class NoPlaysError extends Error {
  constructor() {
    super("Tunelore wrapped: no plays in this year");
  }
}

/** One user's year in music, as sent to the client. Dates are ISO strings. */
export interface WrappedData {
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
  }[];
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
