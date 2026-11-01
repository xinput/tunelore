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

const DAY_MS = 86_400_000;
/** "This week" and "This month" are rolling: the last 7 and 30 days. */
const ROLLING_DAYS: Partial<Record<AffinityPreset, number>> = {
  "This week": 7,
  "This month": 30,
};

/**
 * Dates of an interval as of `now`, in the server time zone. Presets match
 * the client's (services/intervals.ts). "All" starts at the earliest first
 * listen of the selected users.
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
  const rolling = ROLLING_DAYS[spec.name];
  if (rolling) {
    return { start: new Date(now.getTime() - rolling * DAY_MS), end: now };
  }
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (spec.name === "This year") {
    start.setMonth(0, 1);
  }
  return { start, end: now };
}
