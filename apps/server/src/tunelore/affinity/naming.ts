import { CollaborativeMode } from "../../database/queries/collaborative";
import type { AffinityInterval } from "./interval";

const PREFIX = "Tunelore ";
const MAX_NAME = 100;

/** Owner plus selected users, deduped and sorted: the playlist identity. */
export function affinityKey(
  ownerId: string,
  userIds: string[],
): { userIds: string[]; key: string } {
  const ids = [...new Set([ownerId, ...userIds])].sort();
  return { userIds: ids, key: ids.join(",") };
}

/**
 * "Tunelore Alex x Ben x Cleo": owner first, others by username. Five or
 * more users show two names and "+N". Cut on code points to 100 characters.
 */
export function affinityPlaylistName(owner: string, others: string[]): string {
  const sorted = [...others].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" }),
  );
  const names = [owner, ...sorted];
  const shown =
    names.length >= 5
      ? `${names.slice(0, 2).join(" x ")} +${names.length - 2}`
      : names.join(" x ");
  return [...`${PREFIX}${shown}`].slice(0, MAX_NAME).join("").trimEnd();
}

const dayMonth = (d: Date) =>
  d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Preset name, or "12 Mar – 4 Apr 2026" for custom dates. */
export function intervalLabel(spec: AffinityInterval): string {
  if (spec.type === "preset") {
    return spec.name;
  }
  return `${dayMonth(spec.start)} – ${dayMonth(spec.end)} ${spec.end.getFullYear()}`;
}

/** For example "Shared taste · Average · This month · Updated Fri 9 Oct". */
export function affinityDescription(
  mode: CollaborativeMode,
  spec: AffinityInterval,
  now: Date,
): string {
  const modeLabel =
    mode === CollaborativeMode.AVERAGE ? "Average" : "In common";
  const date = now
    .toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
    })
    .replace(/,/g, "");
  return `Shared taste · ${modeLabel} · ${intervalLabel(spec)} · Updated ${date}`;
}
