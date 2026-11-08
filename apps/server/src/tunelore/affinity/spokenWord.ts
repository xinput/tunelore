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

export interface SpokenWordRow {
  track: { name: string };
  album: { name: string };
  artist: { genres?: string[] };
}

export function isSpokenWord(row: SpokenWordRow): boolean {
  return (
    TRACK.test(row.track.name) ||
    ALBUM.test(row.album.name) ||
    (row.artist.genres ?? []).some((g) => GENRE.test(g))
  );
}
