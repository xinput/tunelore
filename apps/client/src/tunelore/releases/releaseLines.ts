import type { Reasons, Release } from "../types";

/** Why a release is in the feed, as a text line; null without a reason. */
export function reasonLine(r: Reasons): string | null {
  if (r.followed && r.plays > 0) return `You follow them · ${r.plays} plays`;
  if (r.followed) return "You follow them";
  if (r.plays > 0) return `You played them ${r.plays}×`;
  return null;
}

const NEW_DAYS = 7;

/** Tunelore found the release within the last week. */
export function isNewRelease(
  r: Pick<Release, "firstSeenAt">,
  now: Date,
): boolean {
  return (
    now.getTime() - new Date(r.firstSeenAt).getTime() < NEW_DAYS * 86_400_000
  );
}

/**
 * A plain new-tab link: iOS opens open.spotify.com in the Spotify app only
 * when it is not rewritten for the preferred browser (see links.ts).
 */
export function spotifyLink(url: string) {
  return { href: url, target: "_blank", rel: "noreferrer" };
}
