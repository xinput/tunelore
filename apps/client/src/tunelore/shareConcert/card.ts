import { DateFormatter } from "../../services/date";
import { daysUntil } from "../concerts/status";
import { parseLocalDate } from "../dates";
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

/** "Concert #42": where this one falls among the concerts the user went to. */
export function concertNumber(
  past: ConcertListItemDto[],
  key: string,
): number | null {
  const went = past
    .filter((i) => i.entry.status === "completed")
    .sort((a, b) => a.event.date.localeCompare(b.event.date));
  const index = went.findIndex((i) => i.event.key === key);
  return index < 0 ? null : index + 1;
}

/** The number this one will get, counting the shows still ahead of it. */
export function upcomingNumber(
  mine: { past: ConcertListItemDto[]; upcoming: ConcertListItemDto[] },
  key: string,
): number | null {
  const went = mine.past.filter((i) => i.entry.status === "completed").length;
  const ahead = mine.upcoming
    .filter((i) => i.entry.status !== "dropped")
    .sort((a, b) => a.event.date.localeCompare(b.event.date));
  const index = ahead.findIndex((i) => i.event.key === key);
  return index < 0 ? null : went + index + 1;
}

/** Looks of the "I'm going" card; the dialog offers the ones the event fits. */
export type GoingStyle = "countdown" | "ticket" | "marquee" | "lineup";

export const GOING_STYLES: { value: GoingStyle; label: string }[] = [
  { value: "countdown", label: "Countdown" },
  { value: "ticket", label: "Ticket" },
  { value: "marquee", label: "Marquee" },
  { value: "lineup", label: "Running order" },
];

/** Longest bill the running order lists; festivals have their own lineups. */
const LINEUP_MAX = 4;

export interface LineupAct {
  name: string;
  headliner: boolean;
}

/** Support acts first, then the headliners; null when it would not fit. */
export function runningOrder(
  e: Pick<ConcertEventDto, "isFestival" | "artists">,
): LineupAct[] | null {
  if (e.isFestival || e.artists.length === 0) return null;
  if (e.artists.length > LINEUP_MAX) return null;
  const acts = e.artists.map((a) => ({ name: a.name, headliner: a.headliner }));
  if (!acts.some((a) => a.headliner)) acts.at(-1)!.headliner = true;
  return [
    ...acts.filter((a) => !a.headliner),
    ...acts.filter((a) => a.headliner),
  ];
}

export function goingStyles(
  e: Pick<ConcertEventDto, "isFestival" | "artists">,
): GoingStyle[] {
  return GOING_STYLES.map((o) => o.value).filter(
    (v) => v !== "lineup" || runningOrder(e) !== null,
  );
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

export interface Marquee {
  /** "Tonight", "Tomorrow" or "Sat, 14 Nov". */
  day: string;
  headline: string;
  /** Font size that keeps the longest word of the headline on one line. */
  size: number;
  support: string[];
}

/** Inner width of the sign's letter board on the 360px card. */
const SIGN_WIDTH = 262;

export function signSize(headline: string): number {
  const longest = Math.max(...headline.split(/\s+/).map((w) => w.length));
  const fit = Math.floor(SIGN_WIDTH / (longest * 0.72));
  const size = headline.length > 16 ? Math.min(fit, 32) : Math.min(fit, 42);
  return Math.max(18, size);
}

/** The letters on the venue sign: who plays and when. */
export function marquee(
  e: Pick<ConcertEventDto, "title" | "date" | "isFestival" | "artists">,
  now: Date,
): Marquee {
  const days = daysUntil(e, now);
  const date = parseLocalDate(e.date.slice(0, 10));
  const day =
    days <= 0
      ? "Tonight"
      : days === 1
        ? "Tomorrow"
        : date
          ? DateFormatter.toWeekdayDayMonth(date)
          : e.date;
  if (e.isFestival) {
    return { day, headline: e.title, size: signSize(e.title), support: [] };
  }
  const headliners = e.artists.filter((a) => a.headliner).map((a) => a.name);
  const headline = headliners.join(" & ") || e.title;
  return {
    day,
    headline,
    size: signSize(headline),
    support: e.artists
      .filter((a) => !a.headliner)
      .map((a) => a.name)
      .slice(0, 2),
  };
}

export function concertFileName(title: string): string {
  return `tunelore-concert-${slug(title) || "show"}.png`;
}

export type CardLayout = GoingStyle | "went";

/** The largest poster on each card; the poster keeps its own shape inside. */
export const POSTER_BOX = {
  countdown: { width: 240, height: 260, radius: 12 },
  ticket: { width: 264, height: 236, radius: 8 },
  marquee: { width: 190, height: 200, radius: 10 },
  lineup: { width: 220, height: 220, radius: 6 },
  went: { width: 140, height: 160, radius: 10 },
} as const satisfies Record<CardLayout, unknown>;
