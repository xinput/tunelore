import mongoose from "mongoose";

import {
  addTrackIdsToUser,
  storeInUser,
  storeFirstListenedAtIfLess,
} from "../database";
import { TrackModel, AlbumModel, ArtistModel } from "../database/Models";
import { Album } from "../database/schemas/album";
import { Artist } from "../database/schemas/artist";
import { Infos } from "../database/schemas/info";
import { SpotifyTrack, Track } from "../database/schemas/track";
import { SpotifyAPI } from "../tools/apis/spotifyApi";
import { longWriteDbLock } from "../tools/lock";
import { logger } from "../tools/logger";
import { Metrics } from "../tools/metrics";
import { minOfArray, uniqBy } from "../tools/misc";
import { isOnlyDuplicateKeys } from "../tools/mongoErrors";
import { compact } from "../tools/utils";

const toTrack = (track: SpotifyTrack): Track => {
  logger.info(
    `Storing non existing track ${track.name} by ${track.artists[0]?.name}`,
  );
  return {
    ...track,
    album: track.album.id,
    artists: track.artists.map((e) => e.id),
  };
};

export const getTracks = async (userId: string, ids: string[]) => {
  const client = new SpotifyAPI(userId);
  const spotifyTracks = compact(await client.getTracks(ids));

  const tracks = spotifyTracks.map<Track>(toTrack);
  Metrics.ingestedTracksTotal.inc({ user: userId }, tracks.length);

  return tracks;
};

export const getAlbums = async (userId: string, ids: string[]) => {
  const client = new SpotifyAPI(userId);
  const spotifyAlbums = compact(await client.getAlbums(ids));

  const albums: Album[] = spotifyAlbums.map((alb) => {
    logger.info(
      `Storing non existing album ${alb.name} by ${alb.artists[0]?.name}`,
    );

    return { ...alb, artists: alb.artists.map((art) => art.id) };
  });
  Metrics.ingestedAlbumsTotal.inc({ user: userId }, albums.length);

  return albums;
};

export const getArtists = async (userId: string, ids: string[]) => {
  const client = new SpotifyAPI(userId);
  const spotifyArtists = compact(await client.getArtists(ids));

  for (const spotifyArtist of spotifyArtists) {
    logger.info(`Storing non existing artist ${spotifyArtist.name}`);
  }

  Metrics.ingestedArtistsTotal.inc({ user: userId }, spotifyArtists.length);

  return spotifyArtists;
};

const relatedOf = (tracks: Track[]) => ({
  tracks,
  artists: [...new Set(tracks.flatMap((e) => e.artists)).values()],
  albums: [...new Set(tracks.map((e) => e.album)).values()],
});

const getTracksAndRelatedAlbumArtists = async (userId: string, ids: string[]) =>
  relatedOf(await getTracks(userId, ids));

export const getTracksAlbumsArtists = async (
  userId: string,
  spotifyTracks: SpotifyTrack[],
  // Tunelore: false uses the given full track objects instead of fetching them again.
  refetch = true,
) => {
  const ids = spotifyTracks.map((track) => track.id);
  const storedTracks: Track[] = await TrackModel.find({ id: { $in: ids } });
  const missingTrackIds = ids.filter(
    (id) =>
      !storedTracks.find((stored) => stored.id.toString() === id.toString()),
  );

  if (missingTrackIds.length === 0) {
    logger.info("No missing tracks, passing...");
    return { tracks: [], albums: [], artists: [] };
  }

  const {
    tracks,
    artists: relatedArtists,
    albums: relatedAlbums,
  } = refetch
    ? await getTracksAndRelatedAlbumArtists(userId, missingTrackIds)
    : relatedOf(
        uniqBy(
          spotifyTracks.filter((t) => missingTrackIds.includes(t.id)),
          (t) => t.id,
        ).map(toTrack),
      );

  const storedAlbums: Album[] = await AlbumModel.find({
    id: { $in: relatedAlbums },
  });
  const missingAlbumIds = relatedAlbums.filter(
    (alb) =>
      !storedAlbums.find((salb) => salb.id.toString() === alb.toString()),
  );

  const storedArtists: Artist[] = await ArtistModel.find({
    id: { $in: relatedArtists },
  });
  const missingArtistIds = relatedArtists.filter(
    (alb) =>
      !storedArtists.find((salb) => salb.id.toString() === alb.toString()),
  );

  const albums =
    missingAlbumIds.length > 0 ? await getAlbums(userId, missingAlbumIds) : [];
  const artists =
    missingArtistIds.length > 0
      ? await getArtists(userId, missingArtistIds)
      : [];

  return { tracks, albums, artists };
};

function ignoreDuplicates(e: unknown) {
  if (!isOnlyDuplicateKeys(e)) throw e;
}

export async function storeTrackAlbumArtist({
  tracks,
  albums,
  artists,
}: {
  tracks?: Track[];
  albums?: Album[];
  artists?: Artist[];
}) {
  // The poll and the import look items up at the same time, so one may have
  // been stored since it was found missing. That copy stays.
  const options = { ordered: false, throwOnValidationError: true } as const;
  if (tracks?.length) {
    await TrackModel.insertMany(
      uniqBy(tracks, (item) => item.id),
      options,
    ).catch(ignoreDuplicates);
  }
  if (albums?.length) {
    await AlbumModel.insertMany(
      uniqBy(albums, (item) => item.id),
      options,
    ).catch(ignoreDuplicates);
  }
  if (artists?.length) {
    await ArtistModel.insertMany(
      uniqBy(artists, (item) => item.id),
      options,
    ).catch(ignoreDuplicates);
  }
}

export async function storeIterationOfLoop(
  userId: string,
  iterationTimestamp: number,
  tracks: Track[],
  albums: Album[],
  artists: Artist[],
  infos: Omit<Infos, "owner">[],
) {
  await longWriteDbLock.run(async () => {
    await storeTrackAlbumArtist({ tracks, albums, artists });

    await addTrackIdsToUser(userId, infos);

    await storeInUser("_id", new mongoose.Types.ObjectId(userId), {
      lastTimestamp: iterationTimestamp,
    });

    const min = minOfArray(infos, (item) => item.played_at.getTime());

    if (min) {
      const minInfo = infos[min.minIndex]?.played_at;
      if (minInfo) {
        await storeFirstListenedAtIfLess(userId, minInfo);
      }
    }
  });
}
