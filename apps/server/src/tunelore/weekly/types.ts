export type WeeklySource = "release" | "top" | "recommendation" | "fallback";

export type WeeklyTrack = {
  /** Spotify track id. */
  id: string;
  uri: string;
  artistName: string;
  title: string;
  source: WeeklySource;
};

export type WeeklyCaps = { total: number; releasesCap: number; topCap: number };
