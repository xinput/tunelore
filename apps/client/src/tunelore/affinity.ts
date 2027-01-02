import { presetLabel } from "./presetRanges";
import type { AffinityIntervalBody, AffinityPlaylist } from "./types";

const PRESETS = ["Today", "This week", "This month", "This year", "All"];

/** Owner plus selected users, deduped and sorted (same rule as the server). */
export function affinityKey(ownerId: string, ids: string[]): string {
  return [...new Set([ownerId, ...ids])].sort().join(",");
}

/**
 * The stored playlist for exactly these users, if any: the viewer's own
 * first, else one another member created.
 */
export function findStored(
  list: AffinityPlaylist[],
  ownerId: string,
  ids: string[],
): AffinityPlaylist | undefined {
  const key = affinityKey(ownerId, ids);
  const matches = list.filter(
    (p) =>
      affinityKey(
        ownerId,
        p.users.map((u) => u.id),
      ) === key,
  );
  return matches.find((p) => p.mine) ?? matches[0];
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
    return "Spotify refused the change. Try Settings → Account → Log in again.";
  }
  return "Could not update the playlist";
}

/** A pasted invite link members can still use, or null. */
export function liveInvite(p: AffinityPlaylist): string | null {
  return p.invite && !p.invite.expired ? p.invite.url : null;
}

/** Spotify invite links expire 7 days after they are made. */
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** One line on how members get the collaborative playlist into Spotify. */
export function inviteHint(
  p: AffinityPlaylist,
  formatDay: (d: Date) => string,
): string {
  if (p.mine) {
    if (liveInvite(p)) {
      const until = new Date(
        new Date(p.invite!.setAt).getTime() + INVITE_TTL_MS,
      );
      return `Invite link shared · expires ${formatDay(until)}`;
    }
    return p.invite
      ? "Invite link expired: paste a new one"
      : "Paste a Spotify invite link so the others can join";
  }
  if (liveInvite(p)) {
    return `Join to see it in Spotify`;
  }
  return p.invite
    ? `${p.owner.username}'s invite link expired: ask for a new one`
    : `Ask ${p.owner.username} for a Spotify invite to open it`;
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

/** For example "Average · Last 30 days" or "In common · 12 Mar – 4 Apr 2026". */
export function affinitySummary(
  mode: AffinityPlaylist["mode"],
  interval: AffinityIntervalBody,
): string {
  const modeLabel = mode === "average" ? "Average" : "In common";
  if (interval.type === "preset") {
    return `${modeLabel} · ${presetLabel(interval.name)}`;
  }
  const start = new Date(interval.start);
  const end = new Date(interval.end);
  return `${modeLabel} · ${dayMonth(start)} – ${dayMonth(end)} ${end.getFullYear()}`;
}
