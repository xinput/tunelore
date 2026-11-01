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

export function concertFileName(title: string): string {
  return `tunelore-concert-${slug(title) || "show"}.png`;
}

/** The largest poster on each card; the poster keeps its own shape inside. */
export const POSTER_BOX = {
  going: { width: 240, height: 260, radius: 12 },
  went: { width: 140, height: 160, radius: 10 },
} as const;
