/** Text on the share card. */

const FEAT = /\s*[([]\s*(?:feat\.?|ft\.?|featuring|with)\s+([^)\]]+)[)\]]/i;

/**
 * Splits "Song (feat. X)" into the title and the featured names, so the
 * title stays short and the guests move to the artist line.
 */
export function splitTitle(name: string): {
  title: string;
  featured: string[];
} {
  const match = name.match(FEAT);
  if (!match) return { title: name, featured: [] };
  return {
    title: name.replace(FEAT, "").trim(),
    featured: (match[1] ?? "")
      .split(/\s*(?:,|&| and )\s*/)
      .map((n) => n.trim())
      .filter(Boolean),
  };
}

/** "A, B & C", with featured names the artist list does not hold yet. */
export function artistLine(artists: string[], featured: string[]): string {
  const known = new Set(artists.map((a) => a.toLowerCase()));
  const names = [
    ...artists,
    ...featured.filter((f) => !known.has(f.toLowerCase())),
  ];
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
}

/** Smaller type for longer titles, so most fit on two lines. */
export function titleSize(title: string): number {
  if (title.length > 42) return 22;
  if (title.length > 26) return 26;
  if (title.length > 14) return 30;
  return 36;
}

export function slug(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

export function songFileName(artist: string, title: string): string {
  const parts = [slug(artist), slug(title)].filter(Boolean);
  return `tunelore-${parts.join("-") || "song"}.png`;
}
