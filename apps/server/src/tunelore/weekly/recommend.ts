import type {
  SpotifyAPI,
  SpotifySearchTrack,
} from "../../tools/apis/spotifyApi";
import { logger } from "../../tools/logger";
import type { DeezerClient } from "./deezer";
import { LastfmError, pickSpotifyMatch, type LastfmClient } from "./lastfm";
import { trackKey } from "./normalize";
import {
  blendArtists,
  deezerSim,
  weightedSample,
  type Candidate,
  type Seed,
  type SimilarList,
} from "./similar";
import type { Played } from "./sources";
import type { WeeklyTrack } from "./types";

const TRACKS_PER_ARTIST = 2;
/** Last.fm error 6: the artist is unknown. */
const LASTFM_NOT_FOUND = 6;

export type RecommendInput = {
  seeds: Seed[];
  /** Artist keys the user already knows well. */
  known: Set<string>;
  /** Ignored artists: Spotify ids and artist keys. */
  ignored: { ids: Set<string>; names: Set<string> };
  played: Played;
  limit: number;
};

export type RecommendDeps = {
  lastfm: LastfmClient | null;
  deezer: DeezerClient | null;
  spotify: Pick<SpotifyAPI, "searchTracks">;
  random: () => number;
  /**
   * Waits between two Spotify searches. A whole build searched back to back,
   * which a 429 could not stop because `orElse` swallows it.
   */
  pause: () => Promise<unknown>;
  /** True while a long 429 blocks every Spotify call. */
  blocked: () => boolean;
};

type TopTrack = { title: string; artist: string };

/** A failing call is logged and yields `empty`; Last.fm error 6 silently. */
async function orElse<T>(what: string, empty: T, load: () => Promise<T>) {
  try {
    return await load();
  } catch (e) {
    if (!(e instanceof LastfmError && e.code === LASTFM_NOT_FOUND)) {
      logger.warn(`Tunelore weekly: ${what} failed`, e);
    }
    return empty;
  }
}

async function similarLists(
  seed: Seed,
  deps: RecommendDeps,
): Promise<SimilarList[]> {
  const lists: SimilarList[] = [];
  const { lastfm, deezer } = deps;
  if (lastfm) {
    const artists = await orElse(`Last.fm similar to ${seed.name}`, [], () =>
      lastfm.similarArtists(seed.name),
    );
    lists.push({
      seed: seed.name,
      source: "lastfm",
      artists: artists.map((a) => ({ name: a.name, sim: a.match })),
    });
  }
  if (deezer) {
    const related = await orElse(
      `Deezer related to ${seed.name}`,
      [],
      async () => {
        const found = await deezer.searchArtist(seed.name);
        return found ? deezer.related(found.id) : [];
      },
    );
    lists.push({
      seed: seed.name,
      source: "deezer",
      artists: related.map((a, i) => ({
        name: a.name,
        sim: deezerSim(i, related.length),
        deezerId: a.id,
      })),
    });
  }
  return lists;
}

function topTracksOf(
  artist: Candidate,
  deps: RecommendDeps,
): Promise<TopTrack[]> {
  const { lastfm, deezer } = deps;
  const what = `top tracks of ${artist.name}`;
  if (deezer && artist.deezerId !== null) {
    const id = artist.deezerId;
    return orElse(what, [], () => deezer.topTracks(id));
  }
  if (lastfm) {
    return orElse(what, [], () => lastfm.topTracks(artist.name));
  }
  return Promise.resolve([]);
}

function searchSpotify(
  deps: RecommendDeps,
  track: TopTrack,
): Promise<SpotifySearchTrack[]> {
  return orElse(`Spotify search for "${track.title}"`, [], () =>
    deps.spotify.searchTracks(track.title, track.artist),
  );
}

/**
 * Tracks of artists similar to the seeds, blended from Last.fm and Deezer and
 * drawn at random by score, so each build differs. Known and ignored artists
 * and tracks played recently are skipped. A failing source contributes
 * nothing.
 */
export async function recommendTracks(
  input: RecommendInput,
  deps: RecommendDeps,
): Promise<WeeklyTrack[]> {
  const { seeds, known, ignored, played, limit } = input;
  if (seeds.length === 0 || limit <= 0 || (!deps.lastfm && !deps.deezer)) {
    return [];
  }
  const lists: SimilarList[] = [];
  for (const seed of seeds) {
    lists.push(...(await similarLists(seed, deps)));
  }
  const candidates = blendArtists({
    seeds,
    lists,
    exclude: new Set([...known, ...ignored.names]),
  });
  const artists = weightedSample(
    candidates,
    (c) => c.score,
    Math.ceil(limit / 2) + 5,
    deps.random,
  );

  const result: WeeklyTrack[] = [];
  const taken = new Set<string>();
  let searched = 0;
  for (const artist of artists) {
    if (result.length >= limit) break;
    if (deps.blocked()) {
      logger.warn(
        "Tunelore weekly: Spotify is rate limited, stopping recommendations",
      );
      break;
    }
    const fresh = (await topTracksOf(artist, deps)).filter(
      (t) => !played.keys.has(trackKey(t.artist, t.title)),
    );
    const picks = weightedSample(
      fresh,
      () => 1,
      TRACKS_PER_ARTIST,
      deps.random,
    );
    for (const track of picks) {
      if (result.length >= limit) break;
      // Paced like the release sync: a burst earned the whole app a 429.
      if (searched > 0) await deps.pause();
      // Checked after the pause: a block can start while this one waits.
      if (deps.blocked()) break;
      searched += 1;
      const match = pickSpotifyMatch(
        track.title,
        track.artist,
        await searchSpotify(deps, track),
      );
      const artistId = match?.artists[0]?.id;
      if (
        !match ||
        played.ids.has(match.id) ||
        taken.has(match.id) ||
        (artistId !== undefined && ignored.ids.has(artistId))
      ) {
        continue;
      }
      taken.add(match.id);
      result.push({
        id: match.id,
        uri: match.uri,
        artistName: match.artists[0]?.name ?? track.artist,
        title: match.name,
        source: "recommendation",
        artistId,
      });
    }
  }
  return result;
}
