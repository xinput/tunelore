import type { WrappedEra } from "./queries";

/** Music from the year you were this old maps the average release year to an age. */
const REFERENCE_AGE = 16;
const MIN_AGE = 10;
const MAX_AGE = 99;

export const musicalAgeOf = (year: number, averageYear: number): number =>
  Math.min(MAX_AGE, Math.max(MIN_AGE, year - averageYear + REFERENCE_AGE));

/**
 * The previous age uses `year - 1` on purpose: unchanged taste reads as "a year
 * older", which is normal.
 */
export const musicalAge = (
  current: WrappedEra | null,
  previous: WrappedEra | null,
  year: number,
): { age: number; previousAge: number | null } | null => {
  if (!current) return null;
  return {
    age: musicalAgeOf(year, current.averageYear),
    previousAge: previous ? musicalAgeOf(year - 1, previous.averageYear) : null,
  };
};
