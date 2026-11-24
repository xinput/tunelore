/** Spotify invite links stop working after 7 days. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Hosts of the links Spotify's "Invite collaborators" share sheet makes. */
const SHORT_HOSTS = new Set(["spotify.link", "spotify.app.link"]);

/**
 * The invite link in normalized form, or null when it is not a Spotify
 * link for this playlist. Full links must name `playlistId`; short links
 * (spotify.link) cannot be checked without following them.
 */
export function parseInviteUrl(
  raw: string,
  playlistId: string | null,
): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    return null;
  }
  if (SHORT_HOSTS.has(url.hostname)) {
    return url.pathname.length > 1 ? url.toString() : null;
  }
  if (url.hostname !== "open.spotify.com") {
    return null;
  }
  // Localized links look like /intl-de/playlist/<id>.
  const match = /^(?:\/intl-[a-z-]+)?\/playlist\/([A-Za-z0-9]+)\/?$/.exec(
    url.pathname,
  );
  if (!match || match[1] !== playlistId) {
    return null;
  }
  return url.toString();
}

export function inviteExpired(setAt: Date | null, now = new Date()): boolean {
  return setAt === null || now.getTime() - setAt.getTime() >= INVITE_TTL_MS;
}
