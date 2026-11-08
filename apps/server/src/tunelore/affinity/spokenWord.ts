/**
 * Spoken-word rows (audiobooks, audio dramas, podcasts) in the affinity ranking.
 *
 * Real podcast episodes and audiobook chapters never reach the database: the
 * privacy import skips entries without a track URI and polling only stores
 * tracks. What does reach it are audiobooks, audio dramas and podcasts that
 * are released as music, e.g. "Kapitel 12 - ..." on an album "Folge 225: ...
 * (ungekürzt)". Spotify gives tracks no type for that, so this goes by names
 * and artist genres.
 */

/** Artist genres of audiobook, audio drama and podcast publishers. */
const GENRE =
  /h[öo]rbuch|h[öo]rb[üu]cher|h[öo]rspiel|audiobook|audio ?drama|podcast|spoken word|lesung/i;

/** Album names: "(ungekürzt)", "Hörbuch", "Folge 225: ...". */
const ALBUM =
  /h[öo]rbuch|h[öo]rspiel|audiobook|ungek[üu]rzt|gek[üu]rzte? |unabridged|abridged|podcast|^folge \d+/i;

/** Track names: "Kapitel 12", "Teil 3 - ...", "... - Chapter 4", "Folge 1". */
const TRACK = /(^|[-–:(] *)(kapitel|chapter|teil|folge|episode) *\d+/i;

type Artist = { genres?: string[] };

/** An artist with an audiobook, audio drama or podcast genre. */
export function isSpokenWordArtist(artist: Artist): boolean {
  return (artist.genres ?? []).some((g) => GENRE.test(g));
}

/** An album row (Affinity by album): album name or artist genre. */
export function isSpokenWordAlbum(row: {
  album: { name: string };
  artist: Artist;
}): boolean {
  return ALBUM.test(row.album.name) || isSpokenWordArtist(row.artist);
}

/** A song row (Affinity by song, the affinity playlist). */
export function isSpokenWord(row: {
  track: { name: string };
  album: { name: string };
  artist: Artist;
}): boolean {
  return TRACK.test(row.track.name) || isSpokenWordAlbum(row);
}

/**
 * Rows fetched beyond the wanted count so spoken word can be dropped and the
 * count still met. One shared audiobook can fill dozens of rows (one per
 * chapter).
 */
export const SPOKEN_WORD_HEADROOM = 200;

/** The first `nb` rows that are not spoken word. */
export function withoutSpokenWord<T>(
  rows: T[],
  test: (row: NoInfer<T>) => boolean,
  nb: number,
): T[] {
  return rows.filter((row) => !test(row)).slice(0, nb);
}
