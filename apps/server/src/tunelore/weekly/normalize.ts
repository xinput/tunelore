/**
 * Folds a title or artist name for comparison: case, accents, bracketed
 * suffixes like "(Live)" and dash suffixes like "- Remastered 2011" are dropped.
 */
export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/\s*[([][^)\]]*[)\]]/g, "")
    .replace(/\s+[-–—]\s+.*$/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function trackKey(artistName: string, title: string): string {
  return `${normalizeText(artistName)}|${normalizeText(title)}`;
}

/** Compares artist names across sources: "Of Mice & Men" = "Of Mice and Men". */
export function artistKey(name: string): string {
  return normalizeText(name.replace(/&/g, " "))
    .replace(/\band\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
