import { expect, it } from "vitest";

import {
  AlbumModel,
  ArtistModel,
  TrackModel,
} from "../../../src/database/Models";
import {
  CollaborativeMode,
  getCollaborativeBestAlbums,
  getCollaborativeBestArtists,
  getCollaborativeBestSongs,
} from "../../../src/database/queries/collaborative";
import { makeUser, playTrack, useMemoryMongo } from "../helpers";

useMemoryMongo();

const START = new Date("2026-01-01");
const END = new Date("2026-02-01");
const times = (n: number) =>
  Array.from({ length: n }, (_, i) => new Date(START.getTime() + 1000 + i));

it("ranks songs, albums and artists by each user's share of plays", async () => {
  const [a, b, silent] = [await makeUser(), await makeUser(), await makeUser()];
  for (const id of ["x", "y", "z"]) {
    // x and y share an album and artist
    const of = id === "z" ? "2" : "1";
    await TrackModel.create({
      id,
      name: id,
      album: `al${of}`,
      artists: [`ar${of}`],
    });
  }
  for (const n of ["1", "2"]) {
    await AlbumModel.create({ id: `al${n}`, name: n, artists: [`ar${n}`] });
    await ArtistModel.create({ id: `ar${n}`, name: n });
  }
  await playTrack(a._id, "x", "ar1", times(3));
  await playTrack(a._id, "z", "ar2", times(1));
  await playTrack(b._id, "x", "ar1", times(1));
  await playTrack(b._id, "y", "ar1", times(1));
  const users = [a, b].map((u) => u._id.toString());
  const args = [users, START, END, CollaborativeMode.AVERAGE, 10] as const;

  const songs = await getCollaborativeBestSongs(...args);
  expect(
    songs.map((s) => [s._id, s.average_percents, s.minima]).slice(0, 2),
  ).toEqual([
    ["x", 0.625, 0.5],
    ["y", 0.25, 0],
  ]);
  const albums = await getCollaborativeBestAlbums(...args);
  expect(albums.map((s) => [s.album.id, s.average_percents])).toEqual([
    ["al1", 0.875],
    ["al2", 0.125],
  ]);
  const artists = await getCollaborativeBestArtists(...args);
  expect(artists.map((s) => [s.artist.id, s.minima])).toEqual([
    ["ar1", 0.75],
    ["ar2", 0],
  ]);

  // Used to fail with a division by zero
  const withSilent = await getCollaborativeBestSongs(
    [...users, silent._id.toString()],
    START,
    END,
    CollaborativeMode.AVERAGE,
    1,
  );
  expect(withSilent[0]?._id).toBe("x");
});
