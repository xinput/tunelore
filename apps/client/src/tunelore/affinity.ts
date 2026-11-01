import { presetLabel } from "./presetRanges";
import type { AffinityIntervalBody, AffinityPlaylist } from "./types";

const PRESETS = ["Today", "This week", "This month", "This year", "All"];

/** Owner plus selected users, deduped and sorted (same rule as the server). */
export function affinityKey(ownerId: string, ids: string[]): string {
  return [...new Set([ownerId, ...ids])].sort().join(",");
}

/** The stored playlist for exactly these users, if any. */
export function findStored(
  list: AffinityPlaylist[],
  ownerId: string,
  ids: string[],
): AffinityPlaylist | undefined {
  const key = affinityKey(ownerId, ids);
  return list.find(
    (p) =>
      affinityKey(
        ownerId,
        p.users.map((u) => u.id),
      ) === key,
  );
}

/**
 * The interval of the Affinity result page, as the server expects it. Falls
 * back to "Today" like `queryToIntervalDetail`.
 */
export function intervalBodyFromQuery(
  query: URLSearchParams,
  prefix: string,
): AffinityIntervalBody {
  const start = query.get(`${prefix}start`);
  const end = query.get(`${prefix}end`);
  if (query.get(`${prefix}type`) === "custom" && start && end) {
    return {
      type: "custom",
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
    };
  }
  const name = query.get(`${prefix}name`) ?? "";
  return {
    type: "preset",
    name: (PRESETS.includes(name) ? name : "Today") as AffinityPresetName,
  };
}

type AffinityPresetName = Extract<
  AffinityIntervalBody,
  { type: "preset" }
>["name"];

/** User-facing text for a failed save or update. */
export function affinityErrorMessage(e: unknown): string {
  const response = (
    e as { response?: { status?: number; data?: { spotifyStatus?: number } } }
  )?.response;
  if (response?.status === 422) {
    return "No shared songs in this period";
  }
  if (response?.status === 409) {
    return "This playlist is already updating";
  }
  if (response?.status === 400 && response.data?.spotifyStatus === 403) {
    return "Spotify refused the change. Try Settings → Account → Relog.";
  }
  return "Could not update the playlist";
}

/** Name the server will give the playlist (owner first, others sorted). */
export function playlistNamePreview(owner: string, others: string[]): string {
  const sorted = [...others].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" }),
  );
  const names = [owner, ...sorted];
  const shown =
    names.length >= 5
      ? `${names.slice(0, 2).join(" x ")} +${names.length - 2}`
      : names.join(" x ");
  return `Tunelore ${shown}`;
}

const dayMonth = (d: Date) =>
  d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** For example "Average · Last 30 days" or "Minima · 12 Mar – 4 Apr 2026". */
export function affinitySummary(
  mode: AffinityPlaylist["mode"],
  interval: AffinityIntervalBody,
): string {
  const modeLabel = mode === "average" ? "Average" : "Minima";
  if (interval.type === "preset") {
    return `${modeLabel} · ${presetLabel(interval.name)}`;
  }
  const start = new Date(interval.start);
  const end = new Date(interval.end);
  return `${modeLabel} · ${dayMonth(start)} – ${dayMonth(end)} ${end.getFullYear()}`;
}
