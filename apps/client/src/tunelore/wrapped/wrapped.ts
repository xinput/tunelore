import type { TimeMachineYear, WrappedData } from "../types";

export type SlideId =
  | "intro"
  | "firstSong"
  | "minutes"
  | "musicalAge"
  | "genres"
  | "songsCount"
  | "songFact"
  | "topSongs"
  | "albums"
  | "topArtist"
  | "artistCards"
  | "discovery"
  | "clock"
  | "live"
  | "era"
  | "vibe"
  | "timeMachineIntro"
  | "timeMachineYear"
  | "summary";

/** `n` is the song rank (1-3) of a songFact or the year of a timeMachineYear. */
export interface SlideEntry {
  id: SlideId;
  n?: number;
}

const SLUGS: Record<SlideId, string> = {
  intro: "intro",
  firstSong: "first-song",
  minutes: "minutes",
  musicalAge: "musical-age",
  genres: "genres",
  songsCount: "songs",
  songFact: "song",
  topSongs: "top-songs",
  albums: "albums",
  topArtist: "top-artist",
  artistCards: "artist-cards",
  discovery: "discovery",
  clock: "when-you-listen",
  live: "live",
  era: "song-era",
  vibe: "music-spot",
  timeMachineIntro: "time-machine",
  timeMachineYear: "time-machine",
  summary: "summary",
};

export function slideSlug(e: SlideEntry): string {
  return e.n === undefined ? SLUGS[e.id] : `${SLUGS[e.id]}-${e.n}`;
}

/** Index of the entry with this slug, -1 when there is none. */
export function slideIndexBySlug(entries: SlideEntry[], slug: string): number {
  return entries.findIndex((e) => slideSlug(e) === slug);
}

/** The slides to show, in story order; a slide without data is left out. */
export function slideList(d: WrappedData, tm: TimeMachineYear[]): SlideEntry[] {
  const one = (id: SlideId, show = true): SlideEntry[] =>
    show ? [{ id }] : [];
  const facts: SlideEntry[] = d.songFacts
    .map((_, i): SlideEntry => ({ id: "songFact", n: i + 1 }))
    .reverse();
  const years: SlideEntry[] = [...tm]
    .sort((a, b) => b.year - a.year)
    .map((y) => ({ id: "timeMachineYear", n: y.year }));
  return [
    ...one("intro"),
    ...one("firstSong", d.firstSong !== null),
    ...one("minutes"),
    ...one("musicalAge", d.musicalAge !== null),
    ...one("genres", d.genres !== null),
    ...one("songsCount", d.distinctSongs > 0),
    ...facts,
    ...one("topSongs"),
    ...one("albums", d.topAlbums.length > 0),
    ...one("topArtist"),
    ...one("artistCards", d.artistCards.length > 0),
    ...one("discovery"),
    ...one("clock"),
    ...one("live", d.concerts !== null),
    ...one("era", d.era !== null),
    ...one("vibe", d.vibe !== null && d.genres !== null),
    ...one("timeMachineIntro", tm.length > 0),
    ...years,
    ...one("summary"),
  ];
}

/** "4×" for plays after a show against before it; null from zero plays. */
export function afterglowMultiple(
  before: number,
  after: number,
): string | null {
  if (before === 0) {
    return null;
  }
  return `${Math.round((after / before) * 10) / 10}×`;
}

export function peakLabel(hour: number): string {
  if (hour >= 5 && hour <= 10) return "Early bird";
  if (hour >= 11 && hour <= 16) return "Daytime listener";
  if (hour >= 17 && hour <= 21) return "Evening listener";
  return "Night owl";
}

export function minutes(ms: number): number {
  return Math.round(ms / 60000);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** For example "16 days and 21 hours", or "5 hours" under a day. */
export function durationText(ms: number): string {
  const hours = Math.round(ms / 3600e3);
  const days = Math.floor(hours / 24);
  if (days === 0) {
    return plural(hours, "hour");
  }
  return `${plural(days, "day")} and ${plural(hours % 24, "hour")}`;
}

/** Change against the previous year in whole percent; null without one. */
export function changeVsPrevious(
  ms: number,
  prev: number | null,
): number | null {
  if (!prev) {
    return null;
  }
  return Math.round(((ms - prev) / prev) * 100);
}

/** "1 Jan – 31 Dec", or "1 Jan – 10 Oct, so far" for the current year. */
export function rangeLabel(d: WrappedData): string {
  if (!d.partial) {
    return "1 Jan – 31 Dec";
  }
  const end = new Date(d.end).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
  return `1 Jan – ${end}, so far`;
}

export function shareFileName(
  year: number,
  index: number,
  entry: SlideEntry,
): string {
  return `tunelore-wrapped-${year}-${index}-${slideSlug(entry)}.png`;
}

/**
 * The year `/wrapped` opens on. In January the new year has almost no plays,
 * so the finished one opens if it has any.
 */
export function defaultWrappedYear(
  { years, current }: { years: number[]; current: number },
  now: Date,
): number {
  const last = current - 1;
  return now.getMonth() === 0 && years.includes(last) ? last : current;
}

/** The year from the URL, `fallback` without one, null when invalid. */
export function parseYearParam(
  param: string | undefined,
  current: number,
  fallback = current,
): number | null {
  if (param === undefined) {
    return fallback;
  }
  if (!/^\d{4}$/.test(param)) {
    return null;
  }
  const year = Number(param);
  return year > current ? null : year;
}

export function wrappedErrorMessage(e: unknown): string {
  const response = (
    e as { response?: { status?: number; data?: { spotifyStatus?: number } } }
  )?.response;
  if (response?.status === 422) {
    return "No plays recorded in this year";
  }
  if (response?.status === 409) {
    return "This playlist is already updating";
  }
  if (response?.status === 400 && response.data?.spotifyStatus === 403) {
    return "Spotify refused the change. Try Settings → Account → Log in again.";
  }
  return "Could not update the playlist";
}

/**
 * Where Close goes: back when the story was opened from inside the app
 * (react-router's first entry has the key "default"), else Home.
 */
export function closeTarget(locationKey: string): -1 | "/" {
  return locationKey === "default" ? "/" : -1;
}

/** "18% more than in 2025", or "… than by this time in 2025" for the current year. */
export function changeLabel(
  change: number,
  previousYear: number,
  partial: boolean,
): string {
  const word = change >= 0 ? "more" : "less";
  const when = partial
    ? `by this time in ${previousYear}`
    : `in ${previousYear}`;
  return `${Math.abs(change)}% ${word} than ${when}`;
}

/** Minutes count-up: eases out cubic over `durationMs`, rounded, never above the target. */
export function countUpValue(
  target: number,
  elapsedMs: number,
  durationMs = 1500,
): number {
  const p = Math.min(1, Math.max(0, elapsedMs / durationMs));
  const eased = 1 - (1 - p) ** 3;
  return Math.min(target, Math.round(target * eased));
}

/** First day (in November) the Home card for Wrapped starts showing. */
export const WRAPPED_SEASON_START_DAY = 20;

/**
 * Whether the Home card for Wrapped is shown: from late November to the end
 * of the year. The Wrapped page itself stays reachable from the menu all year.
 */
export function isWrappedSeason(date: Date): boolean {
  const month = date.getMonth();
  if (month === 11) return true;
  return month === 10 && date.getDate() >= WRAPPED_SEASON_START_DAY;
}
