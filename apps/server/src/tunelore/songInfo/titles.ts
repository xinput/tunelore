import { artistKey, normalizeText } from "../weekly/normalize";

const BRACKETS = /\s*[([][^)\]]*[)\]]/g;
const DASH_SUFFIX = /\s+[-–—]\s+.*$/;
const VARIANT = /\b(live|demo|acoustic|instrumental|karaoke|remix)\b/g;

/** "Karma Police - Remastered 2009" → "Karma Police" (case kept, for search). */
export function searchTitle(name: string): string {
  return name.replace(BRACKETS, "").replace(DASH_SUFFIX, "").trim() || name;
}

/**
 * The version words in the bracketed or dash suffix of a title: "Song (Live)"
 * → ["live"], but "Live Forever" → [], since there the word is the title.
 */
export function variantWords(title: string): string[] {
  const suffixes = [
    ...(title.match(BRACKETS) ?? []),
    title.replace(BRACKETS, "").match(DASH_SUFFIX)?.[0] ?? "",
  ];
  return wordsIn(suffixes.join(" "));
}

function wordsIn(text: string): string[] {
  return [...new Set(text.toLowerCase().match(VARIANT) ?? [])];
}

/**
 * Whether a source's entry is the same version as the Spotify track: both
 * plain, or sharing a version word. `note` is text beside the entry's title
 * that describes its version, like the MusicBrainz disambiguation.
 */
export function sameVersion(
  spotifyTitle: string,
  title: string,
  note = "",
): boolean {
  const wanted = variantWords(spotifyTitle);
  const found = [...variantWords(title), ...wordsIn(note)];
  if (wanted.length === 0) return found.length === 0;
  return wanted.some((w) => found.includes(w));
}

/** Equal after folding; names that fold to nothing ("!!!") compare as written. */
function sameFolded(a: string, b: string, fold: (s: string) => string) {
  const key = fold(a);
  if (key) return key === fold(b);
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function sameTitle(a: string, b: string): boolean {
  return sameFolded(a, b, normalizeText);
}

/** Whether `credit` ("A", "A & B", "A feat. B") names the artist. */
export function creditsArtist(credit: string, artist: string): boolean {
  return [
    credit,
    ...credit.split(/\s*[,;/&]\s*|\s+(?:and|x|feat\.?|ft\.?|featuring)\s+/i),
  ].some((name) => sameFolded(artist, name, artistKey));
}
