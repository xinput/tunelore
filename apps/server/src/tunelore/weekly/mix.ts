import { trackKey } from "./normalize";
import type { WeeklyCaps, WeeklySource, WeeklyTrack } from "./types";

/**
 * Fills the playlist in section order: releases up to their cap, top tracks
 * up to theirs, then recommendations and fallback up to the total. A track
 * already taken (same id, or same artist + title) is skipped and does not
 * count against a cap.
 */
export function mixWeekly(
  sources: Record<WeeklySource, WeeklyTrack[]>,
  { total, releasesCap, topCap }: WeeklyCaps,
): WeeklyTrack[] {
  const result: WeeklyTrack[] = [];
  const ids = new Set<string>();
  const keys = new Set<string>();

  const take = (list: WeeklyTrack[], cap: number) => {
    let taken = 0;
    for (const track of list) {
      if (taken >= cap || result.length >= total) {
        return;
      }
      const key = trackKey(track.artistName, track.title);
      if (ids.has(track.id) || keys.has(key)) {
        continue;
      }
      ids.add(track.id);
      keys.add(key);
      result.push(track);
      taken += 1;
    }
  };

  take(sources.release, releasesCap);
  take(sources.top, topCap);
  take(sources.recommendation, total);
  take(sources.fallback, total);
  return result;
}
