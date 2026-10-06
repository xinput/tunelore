export type RecommendedArtist = { artistId: string; artistName: string };

/** Rows shown before "Show all". */
export const RECOMMENDED_ROWS = 10;

/** Last build's recommended artists without the ignored ones, capped unless `showAll`. */
export function recommendedRows(
  list: RecommendedArtist[],
  ignoredIds: Set<string>,
  showAll: boolean,
): { rows: RecommendedArtist[]; hiddenCount: number } {
  const visible = list.filter((a) => !ignoredIds.has(a.artistId));
  const rows = showAll ? visible : visible.slice(0, RECOMMENDED_ROWS);
  return { rows, hiddenCount: visible.length - rows.length };
}
