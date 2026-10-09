/** Interval presets as the Affinity page sends them. */
export const AFFINITY_PRESETS = [
  "Today",
  "This week",
  "This month",
  "This year",
  "All",
] as const;

export type AffinityPreset = (typeof AFFINITY_PRESETS)[number];

export type AffinityInterval =
  | { type: "preset"; name: AffinityPreset }
  | { type: "custom"; start: Date; end: Date };

/**
 * Dates of an interval as of `now`, in the server time zone. Presets match
 * the client's date-fns calls (weeks start on Sunday). "All" starts at the
 * earliest first listen of the selected users.
 */
export function resolveInterval(
  spec: AffinityInterval,
  firstListenedAt: Date[],
  now: Date,
): { start: Date; end: Date } {
  if (spec.type === "custom") {
    return { start: spec.start, end: spec.end };
  }
  if (spec.name === "All") {
    const times = firstListenedAt.map((d) => d.getTime());
    return { start: new Date(times.length ? Math.min(...times) : 0), end: now };
  }
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (spec.name === "This week") {
    start.setDate(start.getDate() - start.getDay());
  } else if (spec.name === "This month") {
    start.setDate(1);
  } else if (spec.name === "This year") {
    start.setMonth(0, 1);
  }
  return { start, end: now };
}
