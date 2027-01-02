import type { SongLyricsDto } from "../types";

/**
 * The first lines of the lyrics for the collapsed card. A cut lands on a
 * stanza break when one is near, so a verse is not split mid-way.
 */
export function lyricsPreview(
  text: string,
  maxLines: number,
): { text: string; cut: boolean } {
  const lines = text.split("\n");
  if (lines.length <= maxLines + 2) return { text, cut: false };
  let end = maxLines;
  for (let i = maxLines; i >= Math.floor(maxLines * 0.6); i -= 1) {
    if (lines[i]?.trim() === "") {
      end = i;
      break;
    }
  }
  return { text: lines.slice(0, end).join("\n").trimEnd(), cut: true };
}

/** The line shown in place of lyrics; null when there are lyrics to show. */
export function lyricsNote(feed: {
  data: SongLyricsDto | null;
  loading: boolean;
}): string | null {
  const { data, loading } = feed;
  if (!data && loading) return "Looking up lyrics…";
  if (!data || (data.failed && !data.lyrics)) {
    return "Lyrics could not be loaded right now.";
  }
  if (!data.lyrics) return "No lyrics found for this song.";
  if (!data.lyrics.plain) return "Instrumental";
  return null;
}
