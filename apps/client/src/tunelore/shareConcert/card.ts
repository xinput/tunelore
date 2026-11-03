import { daysUntil } from "../concerts/status";
import { slug } from "../shareSong/song";
import type { ConcertEventDto, ConcertListItemDto } from "../types";

export interface Countdown {
  /** The big number; null on the day. */
  value: string | null;
  label: string;
  /** Filled segments of the 7-day bar; null more than a week out. */
  filled: number | null;
}

/** "5 days to go" for the "I'm going" card, with the last week as a bar. */
export function countdown(
  e: Pick<ConcertEventDto, "date" | "endDate">,
  now: Date,
): Countdown {
  const days = daysUntil(e, now);
  if (days === 0) return { value: null, label: "Tonight", filled: 7 };
  if (days < 0) return { value: null, label: "Now on", filled: 7 };
  return {
    value: String(days),
    label: days === 1 ? "day to go" : "days to go",
    filled: days <= 7 ? 7 - days : null,
  };
}

export interface SetlistTeaser {
  songs: string[];
  more: number;
  encoreLast: string | null;
}

const TEASER_SONGS = 3;

/** The headliner's opening songs for the "I was there" card; none for festivals. */
export function setlistTeaser(
  e: Pick<ConcertEventDto, "isFestival" | "artists" | "setlists">,
): SetlistTeaser | null {
  if (e.isFestival) return null;
  const headliner = e.artists.find((a) => a.headliner)?.name;
  const setlist =
    (headliner ? e.setlists[headliner] : undefined) ??
    Object.values(e.setlists)[0];
  if (!setlist) return null;
  const played = (songs: { name: string; tape: boolean }[]) =>
    songs.filter((s) => !s.tape).map((s) => s.name);
  const all = setlist.sets.flatMap((s) => played(s.songs));
  if (all.length === 0) return null;
  const encores = setlist.sets.filter((s) => s.encore > 0);
  const lastEncore = played(encores.at(-1)?.songs ?? []);
  return {
    songs: all.slice(0, TEASER_SONGS),
    more: Math.max(0, all.length - TEASER_SONGS),
    encoreLast: lastEncore.at(-1) ?? null,
  };
}

const year = (i: ConcertListItemDto) => i.event.date.slice(0, 4);

/**
 * "Concert #4 of 2026": where this one falls among the concerts the user went
 * to that year. Scoped to the year because older concert history is patchy.
 */
export function concertNumber(
  past: ConcertListItemDto[],
  key: string,
): number | null {
  const target = past.find((i) => i.event.key === key);
  if (!target) return null;
  const went = past
    .filter((i) => i.entry.status === "completed" && year(i) === year(target))
    .sort((a, b) => a.event.date.localeCompare(b.event.date));
  const index = went.findIndex((i) => i.event.key === key);
  return index < 0 ? null : index + 1;
}

/** The number this one will get that year, counting the shows still ahead of it. */
export function upcomingNumber(
  mine: { past: ConcertListItemDto[]; upcoming: ConcertListItemDto[] },
  key: string,
): number | null {
  const target = mine.upcoming.find((i) => i.event.key === key);
  if (!target) return null;
  const sameYear = (i: ConcertListItemDto) => year(i) === year(target);
  const went = mine.past.filter(
    (i) => i.entry.status === "completed" && sameYear(i),
  ).length;
  const ahead = mine.upcoming
    .filter((i) => i.entry.status !== "dropped" && sameYear(i))
    .sort((a, b) => a.event.date.localeCompare(b.event.date));
  const index = ahead.findIndex((i) => i.event.key === key);
  return index < 0 ? null : went + index + 1;
}

/** Looks of the "I'm going" card; the dialog offers the ones the event fits. */
export type GoingStyle = "countdown" | "ticket" | "firstPlay" | "forecast";

export const GOING_STYLES: { value: GoingStyle; label: string }[] = [
  { value: "countdown", label: "Countdown" },
  { value: "ticket", label: "Ticket" },
  { value: "firstPlay", label: "First play" },
  { value: "forecast", label: "Forecast" },
];

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th … 21st. */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

/**
 * The last stop of the "First play" timeline: how long the wait was, and
 * which time live this is when the user saw the act before.
 */
export function fanSince(
  firstPlay: string,
  eventDate: string,
  seenLive = 0,
): string {
  const years =
    Number(eventDate.slice(0, 4)) - new Date(firstPlay).getFullYear();
  if (seenLive === 0) {
    if (years >= 2) return `${years} years later, live.`;
    if (years === 1) return "A year later, live.";
    return "Now, live.";
  }
  const time = `${ordinal(seenLive + 1)} time live.`;
  if (years >= 2) return `${years} years in, ${time}`;
  if (years === 1) return `A year in, ${time}`;
  return time.charAt(0).toUpperCase() + time.slice(1);
}

/** "90%": the odds a song gets played, from the recent shows. */
export function chance(played: number, shows: number): string {
  return `${Math.round((played / shows) * 100)}%`;
}

// Per device, like the link browser: the last look picked opens next time.
const STYLE_KEY = "tunelore.concertCardStyle";

export function loadGoingStyle(): GoingStyle {
  try {
    const v = localStorage.getItem(STYLE_KEY);
    if (GOING_STYLES.some((o) => o.value === v)) return v as GoingStyle;
  } catch {
    // Storage blocked: fall back to the default
  }
  return "countdown";
}

export function saveGoingStyle(style: GoingStyle): void {
  try {
    localStorage.setItem(STYLE_KEY, style);
  } catch {
    // Storage blocked: the choice lasts until the dialog closes
  }
}

export function concertFileName(title: string): string {
  return `tunelore-concert-${slug(title) || "show"}.png`;
}

export type CardLayout = GoingStyle | "went";

/** The largest poster on each card; the poster keeps its own shape inside. */
export const POSTER_BOX = {
  countdown: { width: 240, height: 260, radius: 12 },
  ticket: { width: 264, height: 236, radius: 8 },
  firstPlay: { width: 128, height: 140, radius: 10 },
  forecast: { width: 96, height: 104, radius: 9 },
  went: { width: 140, height: 160, radius: 10 },
} as const satisfies Record<CardLayout, unknown>;
