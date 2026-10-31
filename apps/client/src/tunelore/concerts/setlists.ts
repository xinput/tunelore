import type { ParsedSetlistDto, SetlistSongDto } from "../types";

export type StageGroup = {
  venueId: string;
  venue: string;
  acts: {
    name: string;
    url: string;
    sets: { name: string; encore: number; songs: SetlistSongDto[] }[];
  }[];
};
export type DayGroup = { day: string; stages: StageGroup[] };

/** An act's second festival day is stored as "Name · YYYY-MM-DD". */
const actName = (key: string) => key.split(" · ")[0] ?? key;

/** Festival day → stage → act; a single show is one day with one stage. Hidden stages are left out. */
export function groupSetlists(
  setlists: Record<string, ParsedSetlistDto>,
  hidden: string[],
): DayGroup[] {
  const days = new Map<string, Map<string, StageGroup>>();
  for (const [key, s] of Object.entries(setlists)) {
    if (hidden.includes(s.venue_id)) continue;
    const stages = days.get(s.date) ?? new Map<string, StageGroup>();
    days.set(s.date, stages);
    const stage = stages.get(s.venue_id) ?? {
      venueId: s.venue_id,
      venue: s.venue_name,
      acts: [],
    };
    stages.set(s.venue_id, stage);
    stage.acts.push({ name: actName(key), url: s.url, sets: s.sets });
  }
  return [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, stages]) => ({
      day,
      stages: [...stages.values()].sort((a, b) =>
        a.venue.localeCompare(b.venue),
      ),
    }));
}
