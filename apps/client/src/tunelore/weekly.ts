export function weeklyCapsError(w: {
  total: number;
  releasesCap: number;
  topCap: number;
}): string | null {
  return w.releasesCap + w.topCap > w.total
    ? "New releases and top tracks together exceed the total"
    : null;
}

export function spotifyPlaylistUrl(id: string): string {
  return `https://open.spotify.com/playlist/${id}`;
}
