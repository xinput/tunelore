/**
 * A push notification cannot open the Spotify app on iOS: the service worker
 * rejects `spotify:` uris, and an open.spotify.com window it opens stays in
 * Safari because universal links only fire on a tapped link. So the service
 * worker opens Tunelore with `?spotify=<url>&title=<title>` and the app asks
 * for one tap on a real link, which iOS hands to the Spotify app.
 */
export interface Handoff {
  url: string;
  title: string;
}

const SPOTIFY_URL = /^https:\/\/open\.spotify\.com\//;

export function readHandoff(params: URLSearchParams): Handoff | null {
  const url = params.get("spotify");
  if (!url || !SPOTIFY_URL.test(url)) return null;
  return { url, title: params.get("title") || "New release" };
}
