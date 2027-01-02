import { InfosModel } from "../../database/Models";
import type { User } from "../../database/schemas/user";
import { getWithDefault } from "../../tools/env";
import { isValidTimezone } from "../../tools/timezone";

/** The timezone the user's stats are grouped in, same as upstream stats. */
export function userTimezone(user: Pick<User, "settings">): string {
  const own = user.settings?.timezone;
  // A bad zone stored before it was validated must not break the sync jobs.
  return own && isValidTimezone(own)
    ? own
    : getWithDefault("TIMEZONE", "Europe/Paris");
}

/** Local wall-clock parts of an instant in a timezone. */
function localParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(date);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/** Offset of the timezone from UTC at an instant, in ms. */
export function offsetAt(date: Date, timeZone: string): number {
  const p = localParts(date, timeZone);
  const asUtc = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second,
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

export function yearOf(date: Date, timeZone: string): number {
  return localParts(date, timeZone).year;
}

/** Local midnight on 1 January of `year` in `timeZone`, as an instant. */
export function startOfYearIn(year: number, timeZone: string): Date {
  const guess = Date.UTC(year, 0, 1);
  const first = guess - offsetAt(new Date(guess), timeZone);
  // The offset at the result can differ from the one at the guess.
  return new Date(guess - offsetAt(new Date(first), timeZone));
}

/**
 * The plays window of a Wrapped year. `start` sits 1 ms before local
 * midnight because basicMatch filters with `$gt`. The current year ends at
 * `now` and is partial.
 */
export function yearRange(
  year: number,
  timeZone: string,
  now: Date,
): { start: Date; end: Date; partial: boolean } {
  const partial = year === yearOf(now, timeZone);
  return {
    start: new Date(startOfYearIn(year, timeZone).getTime() - 1),
    end: partial ? now : startOfYearIn(year + 1, timeZone),
    partial,
  };
}

/** Every year from the first play to now, newest first. */
export function availableYears(
  firstListenedAt: Date | undefined,
  timeZone: string,
  now: Date,
): number[] {
  if (!firstListenedAt) {
    return [];
  }
  const years: number[] = [];
  for (
    let y = yearOf(now, timeZone);
    y >= yearOf(firstListenedAt, timeZone);
    y -= 1
  ) {
    years.push(y);
  }
  return years;
}

/** The years from `availableYears` that have at least one counted play. */
export async function yearsWithPlays(user: User, now: Date): Promise<number[]> {
  const tz = userTimezone(user);
  const years = availableYears(user.firstListenedAt, tz, now);
  const played = await Promise.all(
    years.map((y) => {
      const { start, end } = yearRange(y, tz, now);
      // Same filter as basicMatch in the Wrapped queries.
      return InfosModel.exists({
        owner: user._id,
        blacklistedBy: { $exists: false },
        played_at: { $gt: start, $lt: end },
      });
    }),
  );
  return years.filter((_, i) => played[i]);
}
