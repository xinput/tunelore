import { isSameDay, startOfDay, startOfYear, subDays } from "date-fns";

export type PresetName = "Today" | "This week" | "This month" | "This year";

/**
 * Where a preset period starts as of `now`. Week and month are rolling (the
 * last 7 and 30 days): calendar ones were empty on Sundays and on the 1st.
 * The names stay, as URLs, Affinity and the server use them as keys.
 */
export function presetStart(name: PresetName, now: Date): Date {
  switch (name) {
    case "Today":
      return startOfDay(now);
    case "This week":
      return subDays(now, 7);
    case "This month":
      return subDays(now, 30);
    case "This year":
      return startOfYear(now);
  }
}

const MAX_AGE_MS = 60 * 60 * 1000;

/** Periods computed at `since` no longer fit `now`: another day, or an hour old. */
export function presetsAreOld(since: Date, now: Date): boolean {
  return !isSameDay(since, now) || now.getTime() - since.getTime() > MAX_AGE_MS;
}

const LABELS: Record<string, string> = {
  "This week": "Last 7 days",
  "This month": "Last 30 days",
  All: "All time",
};

const SHORT_LABELS: Record<string, string> = {
  "This week": "7 days",
  "This month": "30 days",
  "This year": "Year",
};

/** What a period is called on screen; the name stays the stable key. */
export function presetLabel(name: string): string {
  return LABELS[name] ?? name;
}

export function presetShortLabel(name: string): string {
  return SHORT_LABELS[name] ?? name;
}
