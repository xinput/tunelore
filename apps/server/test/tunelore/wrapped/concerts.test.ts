import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { ArtistModel } from "../../../src/database/Models";
import type { User } from "../../../src/database/schemas/user";
import type {
  ConcertEvent,
  ConcertStatus,
  ParsedSetlist,
} from "../../../src/tunelore/concerts/types";
import { ConcertEventModel, ConcertModel } from "../../../src/tunelore/models";
import { wrappedConcerts } from "../../../src/tunelore/wrapped/concerts";
import { eventDoc } from "../concerts/fixtures";
import { makeUser, playTrack, useMemoryMongo } from "../helpers";

useMemoryMongo();

const NOW = new Date("2026-10-10T12:00:00Z");
const DAY = 86_400_000;

function setlist(
  songs: { name: string; tape?: boolean }[],
  probable = false,
): ParsedSetlist {
  return {
    setlist_id: "s",
    url: "",
    tour: "",
    date: "2025-01-01",
    venue_id: "v",
    venue_name: "",
    last_updated: "",
    sets: [
      {
        name: "",
        encore: 0,
        songs: songs.map((s) => ({
          name: s.name,
          cover: null,
          with: null,
          tape: !!s.tape,
          info: "",
        })),
      },
    ],
    ...(probable ? { probable } : {}),
  };
}

async function concert(
  u: User,
  key: string,
  o: Partial<ConcertEvent>,
  status: ConcertStatus = "completed",
) {
  if (!(await ConcertEventModel.exists({ key }))) {
    await ConcertEventModel.create(eventDoc(key, o));
  }
  await ConcertModel.create({ userId: u._id, eventKey: key, status });
}

const act = (name: string) => [{ name, mbid: "", headliner: true }];

/** `n` plays of the artist, one per hour from `iso`. */
async function plays(u: User, artistId: string, iso: string, n: number) {
  const t = new Date(iso).getTime();
  await playTrack(
    u._id as Types.ObjectId,
    `t-${artistId}`,
    artistId,
    Array.from({ length: n }, (_, i) => new Date(t + i * 3600_000)),
  );
}

describe("wrappedConcerts", () => {
  it("is null without completed concerts in the year", async () => {
    const u = await makeUser();
    await concert(u, "eventim:a", { date: "2024-05-01" });
    await concert(u, "eventim:b", { date: "2025-05-01" }, "planning");
    expect(await wrappedConcerts(u, 2025, NOW)).toBeNull();
  });

  it("counts shows, acts and songs heard of the year only", async () => {
    const u = await makeUser();
    await concert(u, "setlistfm:a", {
      date: "2025-03-01",
      artists: act("Architects"),
      setlists: {
        Architects: setlist([
          { name: "Doomsday" },
          { name: "Intro", tape: true },
        ]),
        Loathe: setlist([{ name: "Gored" }], true),
      },
    });
    await concert(u, "eventim:b", {
      date: "2025-09-01",
      artists: act("Architects"),
    });
    await concert(u, "eventim:c", {
      date: "2024-09-01",
      artists: act("Gojira"),
    });
    const c = await wrappedConcerts(u, 2025, NOW);
    expect(c).toMatchObject({
      shows: 2,
      acts: 2,
      songsHeard: 1,
      mostSeen: { name: "Architects", shows: 2 },
      afterglow: null,
    });
  });

  it("has no most-seen act when every act was seen once", async () => {
    const u = await makeUser();
    await concert(u, "eventim:a", { date: "2025-03-01", artists: act("A") });
    await concert(u, "eventim:b", { date: "2025-04-01", artists: act("B") });
    expect((await wrappedConcerts(u, 2025, NOW))?.mostSeen).toBeNull();
  });

  it("finds the show whose act the user played most more afterwards", async () => {
    const u = await makeUser();
    await ArtistModel.create({ id: "ar1", name: "Architects" });
    await ArtistModel.create({ id: "ar2", name: "Gojira" });
    await concert(u, "eventim:a", {
      date: "2025-03-10",
      artists: act("architects"),
    });
    await concert(u, "eventim:b", {
      date: "2025-06-10",
      artists: act("Gojira"),
    });
    // Architects: 2 before, 8 after; Gojira: 10 before, 12 after
    await plays(u, "ar1", "2025-02-20T10:00:00Z", 2);
    await plays(u, "ar1", "2025-03-15T10:00:00Z", 8);
    await plays(u, "ar2", "2025-05-20T10:00:00Z", 10);
    await plays(u, "ar2", "2025-06-15T10:00:00Z", 12);
    const c = await wrappedConcerts(u, 2025, NOW);
    expect(c?.afterglow).toEqual({
      id: "ar1",
      name: "Architects",
      imageUrl: null,
      date: "2025-03-10",
      before: 2,
      after: 8,
    });
  });

  it("leaves out shows whose 30 days after are not over yet", async () => {
    const u = await makeUser();
    await ArtistModel.create({ id: "ar1", name: "Architects" });
    const date = new Date(NOW.getTime() - 10 * DAY).toISOString().slice(0, 10);
    await concert(u, "eventim:a", { date, artists: act("Architects") });
    await plays(u, "ar1", `${date}T23:00:00Z`, 9);
    expect((await wrappedConcerts(u, 2026, NOW))?.afterglow).toBeNull();
  });

  it("has no afterglow when plays did not go up", async () => {
    const u = await makeUser();
    await ArtistModel.create({ id: "ar1", name: "Architects" });
    await concert(u, "eventim:a", {
      date: "2025-03-10",
      artists: act("Architects"),
    });
    await plays(u, "ar1", "2025-02-20T10:00:00Z", 6);
    await plays(u, "ar1", "2025-03-15T10:00:00Z", 6);
    expect((await wrappedConcerts(u, 2025, NOW))?.afterglow).toBeNull();
  });
});
