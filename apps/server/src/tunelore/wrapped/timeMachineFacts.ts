const FOUND_PLAYS = 500;
const LOOP_MS = 60_000_000;
const ALBUM_PLAYS = 100;
const STILL_PLAYING_PLAYS = 5;
const FADED_MS = 3_600_000;

export type TimeMachineFact =
  | { kind: "found"; artistName: string; playsSince: number }
  | { kind: "peakYear"; artistName: string; ms: number }
  | { kind: "loop"; songName: string; artistName: string; ms: number }
  | { kind: "album"; albumName: string; artistName: string; plays: number }
  | { kind: "stillPlaying"; songName: string; playsNow: number }
  | { kind: "faded"; artistName: string; msNow: number }
  | { kind: "minutes" };

/** What `pickYearFact` needs to know about one earlier year. */
export interface YearFactInput {
  topArtist: { name: string; ms: number };
  topSong: { name: string; artistName: string; ms: number } | null;
  topAlbum: { name: string; artistName: string; plays: number } | null;
  bestNewFind: { name: string } | null;
  /** Plays of the best new find from that year to the story year. */
  foundPlaysSince: number | null;
  /** That year was the top artist's year with the most minutes ever. */
  topArtistPeak: boolean;
  /** Plays of the top song in the story year. */
  topSongPlaysNow: number;
  /** Minutes (ms) of the top artist in the story year. */
  topArtistMsNow: number;
}

/**
 * The first fact that applies, in spec order, skipping `previousKind` (the
 * kind of the next newer year) so neighbouring slides differ.
 */
export function pickYearFact(
  c: YearFactInput,
  previousKind: TimeMachineFact["kind"] | null,
): TimeMachineFact {
  const candidates: (() => TimeMachineFact | null)[] = [
    () =>
      c.bestNewFind && (c.foundPlaysSince ?? 0) >= FOUND_PLAYS
        ? {
            kind: "found",
            artistName: c.bestNewFind.name,
            playsSince: c.foundPlaysSince!,
          }
        : null,
    () =>
      c.topArtistPeak
        ? { kind: "peakYear", artistName: c.topArtist.name, ms: c.topArtist.ms }
        : null,
    () =>
      c.topSong && c.topSong.ms >= LOOP_MS
        ? {
            kind: "loop",
            songName: c.topSong.name,
            artistName: c.topSong.artistName,
            ms: c.topSong.ms,
          }
        : null,
    () =>
      c.topAlbum && c.topAlbum.plays >= ALBUM_PLAYS
        ? {
            kind: "album",
            albumName: c.topAlbum.name,
            artistName: c.topAlbum.artistName,
            plays: c.topAlbum.plays,
          }
        : null,
    () =>
      c.topSong && c.topSongPlaysNow >= STILL_PLAYING_PLAYS
        ? {
            kind: "stillPlaying",
            songName: c.topSong.name,
            playsNow: c.topSongPlaysNow,
          }
        : null,
    () =>
      c.topArtistMsNow < FADED_MS
        ? {
            kind: "faded",
            artistName: c.topArtist.name,
            msNow: c.topArtistMsNow,
          }
        : null,
  ];
  for (const candidate of candidates) {
    const fact = candidate();
    if (fact && fact.kind !== previousKind) {
      return fact;
    }
  }
  return { kind: "minutes" };
}
