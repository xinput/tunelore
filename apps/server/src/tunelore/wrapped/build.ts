import type { User } from "../../database/schemas/user";
import { artistCards, topAlbums } from "./albumsArtists";
import { musicalAge } from "./musicalAge";
import { startOfYearIn, userTimezone, yearOf, yearRange } from "./period";
import {
  discovery,
  distinctCounts,
  era,
  firstSong,
  genres,
  hours,
  peakMonthOf,
  topArtists,
  topSongs,
  totals,
} from "./queries";
import { songFacts } from "./songFacts";
import { NoPlaysError, type WrappedYear } from "./types";
import { pickVibe } from "./vibe";

const TOP = 5;
const FACT_SONGS = 3;
const LATE_HOURS = new Set([20, 21, 22, 23, 0, 1, 2, 3]);

/** The first hour with the most listening time. */
export function peakHourOf(hourMs: number[]): number {
  return hourMs.indexOf(Math.max(...hourMs));
}

/** Share of plays from 20:00 to 03:59; 0 without plays. */
export function lateShare(hourPlays: number[]): number {
  const all = hourPlays.reduce((s, n) => s + n, 0);
  if (all === 0) {
    return 0;
  }
  const late = hourPlays.reduce(
    (s, n, h) => s + (LATE_HOURS.has(h) ? n : 0),
    0,
  );
  return late / all;
}

/** Computes a user's Wrapped year. Throws NoPlaysError for a year without plays. */
export async function buildWrapped(
  user: User,
  year: number,
  now = new Date(),
): Promise<WrappedYear> {
  const tz = userTimezone(user);
  const { start, end, partial } = yearRange(year, tz, now);
  const total = await totals(user, start, end);
  if (total.plays === 0) {
    throw new NoPlaysError();
  }
  const firstYear =
    !user.firstListenedAt || yearOf(user.firstListenedAt, tz) === year;
  // The current year is compared with the same part of last year.
  const lastYear = yearRange(year - 1, tz, now);
  const previous = partial
    ? {
        start: lastYear.start,
        end: new Date(
          startOfYearIn(year - 1, tz).getTime() +
            (end.getTime() - startOfYearIn(year, tz).getTime()),
        ),
      }
    : lastYear;
  const [
    prevTotal,
    artists,
    songs,
    hour,
    disc,
    eraData,
    prevEra,
    first,
    counts,
    genreData,
    albums,
  ] = await Promise.all([
    totals(user, previous.start, previous.end),
    topArtists(user, start, end, TOP),
    topSongs(user, start, end, TOP),
    hours(user, start, end),
    discovery(user, start, end, !firstYear),
    era(user, start, end, year),
    // The quiz compares with all of last year, matching last year's own story.
    era(user, lastYear.start, lastYear.end, year - 1),
    firstSong(user, start, end),
    distinctCounts(user, start, end),
    genres(user, start, end, total.plays),
    topAlbums(user, start, end, TOP),
  ]);
  const [peakMonth, facts, cards] = await Promise.all([
    peakMonthOf(user, start, end, artists[0]!.id),
    songFacts(
      user,
      songs.slice(0, FACT_SONGS).map((s) => s.id),
      start,
      end,
    ),
    artistCards(
      user,
      start,
      end,
      artists.map((a) => a.id),
      total.ms,
    ),
  ]);
  const peakHour = peakHourOf(hour.hourMs);
  const late = lateShare(hour.hourPlays);
  return {
    year,
    partial,
    start: start.toISOString(),
    end: end.toISOString(),
    firstYear,
    totalMs: total.ms,
    totalPlays: total.plays,
    monthMs: total.monthMs,
    previousYearMs: prevTotal.plays === 0 ? null : prevTotal.ms,
    topArtists: artists,
    topArtistPeakMonth: peakMonth,
    topSongs: songs.map(({ id, name, artistName, imageUrl, plays, ms }) => ({
      id,
      name,
      artistName,
      imageUrl,
      plays,
      ms,
    })),
    firstSong: first && { ...first, playedAt: first.playedAt.toISOString() },
    musicalAge: musicalAge(eraData, prevEra, year),
    genres: genreData,
    songFacts: facts,
    distinctSongs: counts.songs,
    distinctAlbums: counts.albums,
    topAlbums: albums,
    artistCards: cards.map((c) => ({
      ...c,
      firstPlayedAt: c.firstPlayedAt.toISOString(),
    })),
    vibe: pickVibe({
      genres: genreData,
      lateShare: late,
      averageYear: eraData?.averageYear ?? null,
      peakHour,
    }),
    hourMs: hour.hourMs,
    peakHour,
    lateShare: late,
    distinctArtists: disc.distinctArtists,
    newArtists: disc.newArtists,
    bestNewFind: disc.bestNewFind && {
      ...disc.bestNewFind,
      firstPlayedAt: disc.bestNewFind.firstPlayedAt.toISOString(),
    },
    era: eraData,
  };
}
