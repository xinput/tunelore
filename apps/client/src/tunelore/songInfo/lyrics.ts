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
