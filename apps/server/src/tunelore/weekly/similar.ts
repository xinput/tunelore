import { artistKey } from "./normalize";

/** Score multiplier for an artist that both sources suggest. */
const AGREEMENT_BONUS = 1.5;

export type Seed = { name: string; plays: number };
export type SimilarSource = "lastfm" | "deezer";
/** One source's similar artists for one seed; `sim` is in [0, 1]. */
export type SimilarList = {
  seed: string;
  source: SimilarSource;
  artists: { name: string; sim: number; deezerId?: number }[];
};
export type Candidate = {
  key: string;
  name: string;
  score: number;
  deezerId: number | null;
};

/** Deezer ranks related artists without a score: first 1, last 1/length. */
export function deezerSim(rank: number, length: number): number {
  return 1 - rank / length;
}

/**
 * Sums seed weight × similarity over all seeds and sources, with a bonus for
 * artists both sources name. Seeds and `exclude` (artist keys) are dropped.
 * Best first.
 */
export function blendArtists(input: {
  seeds: Seed[];
  lists: SimilarList[];
  exclude: Set<string>;
}): Candidate[] {
  const topPlays = Math.max(0, ...input.seeds.map((s) => s.plays));
  const weights = new Map(
    input.seeds.map((s) => [
      artistKey(s.name),
      topPlays > 0 ? s.plays / topPlays : 0,
    ]),
  );
  const entries = new Map<
    string,
    Candidate & { sources: Set<SimilarSource> }
  >();
  for (const list of input.lists) {
    const weight = weights.get(artistKey(list.seed)) ?? 0;
    for (const artist of list.artists) {
      const key = artistKey(artist.name);
      if (weights.has(key) || input.exclude.has(key)) continue;
      const entry = entries.get(key) ?? {
        key,
        name: artist.name,
        score: 0,
        deezerId: null,
        sources: new Set<SimilarSource>(),
      };
      entry.score += weight * artist.sim;
      entry.sources.add(list.source);
      if (artist.deezerId !== undefined) entry.deezerId ??= artist.deezerId;
      entries.set(key, entry);
    }
  }
  return [...entries.values()]
    .map(({ sources, ...c }) => ({
      ...c,
      score: sources.size > 1 ? c.score * AGREEMENT_BONUS : c.score,
    }))
    .sort((a, b) => b.score - a.score);
}

/**
 * Draws up to `n` distinct items, each with probability proportional to its
 * weight (Efraimidis–Spirakis). Items with weight ≤ 0 are never drawn.
 */
export function weightedSample<T>(
  items: T[],
  weight: (item: T) => number,
  n: number,
  random: () => number,
): T[] {
  return items
    .flatMap((item) => {
      const w = weight(item);
      return w > 0 ? [{ item, key: Math.pow(random(), 1 / w) }] : [];
    })
    .sort((a, b) => b.key - a.key)
    .slice(0, n)
    .map((e) => e.item);
}
