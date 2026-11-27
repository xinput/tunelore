import type { WrappedData } from "../types";

export type SlideId =
  | "intro"
  | "minutes"
  | "topArtist"
  | "topSongs"
  | "clock"
  | "discovery"
  | "live"
  | "era"
  | "summary";

const ALL_SLIDES: SlideId[] = [
  "intro",
  "minutes",
  "topArtist",
  "topSongs",
  "clock",
  "discovery",
  "live",
  "era",
  "summary",
];

const SLUGS: Record<SlideId, string> = {
  intro: "intro",
  minutes: "minutes",
  topArtist: "top-artist",
  topSongs: "top-songs",
  clock: "when-you-listen",
  discovery: "discovery",
  live: "live",
  era: "song-era",
  summary: "summary",
};

/** The slides to show; a slide without data is left out. */
export function slideList(d: WrappedData): SlideId[] {
  return ALL_SLIDES.filter(
    (id) =>
      (id !== "era" || d.era !== null) &&
      (id !== "live" || d.concerts !== null),
  );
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
  id: SlideId,
): string {
  return `tunelore-wrapped-${year}-${index}-${SLUGS[id]}.png`;
}

/** The year from the URL, the current year without one, null when invalid. */
export function parseYearParam(
  param: string | undefined,
  current: number,
): number | null {
  if (param === undefined) {
    return current;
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
    return "Spotify refused the change. Try Settings → Account → Relog.";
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
