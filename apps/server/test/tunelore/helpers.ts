import { sign } from "jsonwebtoken";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose, { Types } from "mongoose";
import { afterAll, beforeAll, beforeEach, vi, type Mock } from "vitest";

import {
  ArtistModel,
  InfosModel,
  TrackModel,
  UserModel,
} from "../../src/database/Models";
import {
  createPrivateData,
  getPrivateData,
} from "../../src/database/queries/privateData";
import type { User } from "../../src/database/schemas/user";
import {
  tuneloreModels,
  type Release,
  type TlEvent,
} from "../../src/tunelore/models";
import { dedupeFixtureEvent } from "./events-fixtures";

export function useMemoryMongo(): void {
  let server: MongoMemoryServer | undefined;

  beforeAll(async () => {
    server = await MongoMemoryServer.create();
    await mongoose.connect(server.getUri());
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((c) => c.deleteMany({})));
    await Promise.all(tuneloreModels.map((m) => m.syncIndexes()));
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await server?.stop();
  });
}

let counter = 0;

export async function makeUser(overrides: Partial<User> = {}): Promise<User> {
  counter += 1;
  const user = await UserModel.create({
    username: `user${counter}`,
    spotifyId: `spotify-user-${counter}`,
    settings: { dateFormat: "default" },
    ...overrides,
  });
  return user.toObject() as User;
}

export async function addPlays(
  userId: Types.ObjectId | string,
  artistId: string,
  count: number,
  playedAt: Date,
): Promise<void> {
  const docs = Array.from({ length: count }, (_, i) => ({
    owner: userId,
    id: `track-${artistId}-${i}`,
    albumId: `album-${artistId}`,
    primaryArtistId: artistId,
    artistIds: [artistId],
    durationMs: 180000,
    played_at: playedAt,
  }));
  await InfosModel.insertMany(docs);
}

/** Caches a track and its primary artist like the play importer does. */
export async function knownTrack(
  id: string,
  title: string,
  artistId: string,
  artist: string,
): Promise<void> {
  await TrackModel.create({ id, name: title, artists: [artistId] });
  if (!(await ArtistModel.exists({ id: artistId }))) {
    await ArtistModel.create({ id: artistId, name: artist });
  }
}

/** One play of track `id` per date. */
export async function playTrack(
  owner: Types.ObjectId,
  id: string,
  artistId: string,
  times: Date[],
  extra: Record<string, unknown> = {},
): Promise<void> {
  await InfosModel.insertMany(
    times.map((played_at) => ({
      owner,
      id,
      albumId: `album-${id}`,
      primaryArtistId: artistId,
      artistIds: [artistId],
      durationMs: 180_000,
      played_at,
      ...extra,
    })),
  );
}

export function stubFetch(
  handler: (url: URL, init?: RequestInit) => Response | Promise<Response>,
): Mock {
  const mock = vi.fn(
    async (input: string | URL | Request, init?: RequestInit) => {
      const raw = input instanceof Request ? input.url : input.toString();
      return handler(new URL(raw), init);
    },
  );
  vi.stubGlobal("fetch", mock);
  return mock;
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Eventim search-API product fixture. */
export function eventimProduct(
  id: string,
  name: string,
  performers: string[],
  o: { date?: string; geo?: Record<string, number> } = {},
): Record<string, unknown> {
  return {
    productId: id,
    name,
    link: `/event/${id}/`,
    imageUrl: `https://cdn.eventim.de/${id}.jpg`,
    attractions: performers.map((p) => ({ name: p })),
    typeAttributes: {
      liveEntertainment: {
        startDate: `${o.date ?? "2026-11-01"}T20:00:00`,
        location: {
          name: "Test Venue",
          city: "Düsseldorf",
          geoLocation: o.geo ?? { latitude: 51.2277, longitude: 6.7735 },
        },
      },
    },
  };
}

export function releaseFixture(id: string, o: Partial<Release> = {}): Release {
  return {
    id,
    artistId: "a",
    artistName: "A",
    title: `Release ${id}`,
    type: "album",
    releaseDate: "2026-09-15",
    spotifyUrl: `https://open.spotify.com/album/${id}`,
    spotifyUri: `spotify:album:${id}`,
    coverUrl: null,
    firstSeenAt: new Date("2026-09-15T08:00:00Z"),
    ...o,
  };
}

/** Upcoming event near Düsseldorf by default; wraps the shared event builder. */
export function eventFixture(id: string, o: Partial<TlEvent> = {}): TlEvent {
  return dedupeFixtureEvent({
    id,
    artistName: "A",
    artistId: "a",
    eventName: "A",
    venueName: `Venue ${id}`,
    venueLat: 51.2277,
    venueLon: 6.7735,
    datetime: "2026-11-01T20:00:00",
    ...o,
  });
}

/** Cookie header value that passes upstream `logged` for `userId`. */
export async function authCookie(userId: string): Promise<string> {
  if (!(await getPrivateData())) {
    await createPrivateData();
  }
  const privateData = await getPrivateData();
  const token = sign({ userId }, privateData!.jwtPrivateKey, {
    expiresIn: "1h",
  });
  return `token=${token}`;
}
