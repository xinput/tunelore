import { InfosModel } from "../../database/Models";
import { basicMatch } from "../../database/queries/statsTools";
import type { User } from "../../database/schemas/user";
import { userTimezone, yearOf } from "./period";

export type SongFact =
  | { kind: "streak"; days: number }
  | { kind: "oneDay"; plays: number; date: string }
  | { kind: "firstMonth"; month: number }
  | { kind: "total"; plays: number };

const MAX_SONGS = 3;
const MIN_STREAK = 5;
const MIN_ONE_DAY = 10;
const DAY_MS = 86_400_000;

/** Local month (1-12) of an instant in a timezone. */
function monthOf(date: Date, timeZone: string): number {
  const month = new Intl.DateTimeFormat("en-US", { timeZone, month: "numeric" })
    .formatToParts(date)
    .find((p) => p.type === "month")?.value;
  return Number(month);
}

/**
 * The most striking fact about a song: a streak of days, a binge day, the
 * month it entered the user's life this year, else its play count.
 */
export function pickSongFact(
  s: {
    streak: number;
    maxDay: { plays: number; date: string };
    firstEver: Date;
    plays: number;
  },
  year: number,
  tz: string,
): SongFact {
  if (s.streak >= MIN_STREAK) {
    return { kind: "streak", days: s.streak };
  }
  if (s.maxDay.plays >= MIN_ONE_DAY) {
    return { kind: "oneDay", ...s.maxDay };
  }
  if (yearOf(s.firstEver, tz) === year) {
    const month = monthOf(s.firstEver, tz);
    if (month >= 2) {
      return { kind: "firstMonth", month };
    }
  }
  return { kind: "total", plays: s.plays };
}

/** Longest run of consecutive calendar days among sorted YYYY-MM-DD strings. */
function longestStreak(dates: string[]): number {
  let best = 0;
  let run = 0;
  let prev: number | undefined;
  for (const d of dates) {
    // Calendar dates as UTC midnights, so DST never splits a run.
    const day = Date.parse(`${d}T00:00:00Z`);
    run = prev !== undefined && day - prev === DAY_MS ? run + 1 : 1;
    best = Math.max(best, run);
    prev = day;
  }
  return best;
}

export async function songFacts(
  user: User,
  songIds: string[],
  start: Date,
  end: Date,
): Promise<{ id: string; fact: SongFact }[]> {
  const ids = songIds.slice(0, MAX_SONGS);
  if (ids.length === 0) {
    return [];
  }
  const tz = userTimezone(user);
  const [days, firsts]: [
    { _id: { id: string; date: string }; plays: number }[],
    { _id: string; firstEver: Date }[],
  ] = await Promise.all([
    InfosModel.aggregate([
      ...basicMatch(user._id, start, end),
      { $match: { id: { $in: ids } } },
      {
        $group: {
          _id: {
            id: "$id",
            date: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$played_at",
                timezone: tz,
              },
            },
          },
          plays: { $sum: 1 },
        },
      },
    ]),
    InfosModel.aggregate([
      ...basicMatch(user._id, new Date(0), new Date(8.64e15)),
      { $match: { id: { $in: ids } } },
      { $group: { _id: "$id", firstEver: { $min: "$played_at" } } },
    ]),
  ]);
  const year = yearOf(new Date(end.getTime() - 1), tz);
  return ids.flatMap((id) => {
    const mine = days
      .filter((d) => d._id.id === id)
      .sort((a, b) => a._id.date.localeCompare(b._id.date));
    const firstEver = firsts.find((f) => f._id === id)?.firstEver;
    if (mine.length === 0 || !firstEver) {
      return [];
    }
    const maxDay = mine.reduce((m, d) => (d.plays > m.plays ? d : m));
    return [
      {
        id,
        fact: pickSongFact(
          {
            streak: longestStreak(mine.map((d) => d._id.date)),
            maxDay: { plays: maxDay.plays, date: maxDay._id.date },
            firstEver,
            plays: mine.reduce((n, d) => n + d.plays, 0),
          },
          year,
          tz,
        ),
      },
    ];
  });
}
