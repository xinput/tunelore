import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import { CollaborativeMode } from "../../../src/database/queries/collaborative";
import { SpotifyAPI } from "../../../src/tools/apis/spotifyApi";
import {
  deleteAffinityPlaylist,
  findAffinityById,
  findAffinityByKey,
  findAffinityForMember,
  findSharedAffinityByKey,
  listAffinityPlaylists,
  setAffinityState,
  upsertAffinitySettings,
} from "../../../src/tunelore/affinity/store";
import { makeUser, useMemoryMongo } from "../helpers";

useMemoryMongo();

function settings(ids: Types.ObjectId[], nb = 50) {
  const sorted = [...ids].sort((a, b) =>
    a.toString().localeCompare(b.toString()),
  );
  return {
    userIds: sorted,
    key: sorted.map(String).join(","),
    name: "Tunelore test",
    interval: { type: "preset" as const, name: "This month" as const },
    mode: CollaborativeMode.AVERAGE,
    nb,
  };
}

describe("affinity playlist store", () => {
  it("keeps one document per owner and key; later settings win, playlistId stays", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const first = await upsertAffinitySettings(
      owner._id,
      settings([owner._id, other._id]),
    );
    await setAffinityState(first._id, { playlistId: "pl1" });
    const second = await upsertAffinitySettings(owner._id, {
      ...settings([owner._id, other._id], 25),
      mode: CollaborativeMode.MINIMA,
    });
    expect(second._id).toEqual(first._id);
    expect(second.nb).toBe(25);
    expect(second.mode).toBe(CollaborativeMode.MINIMA);
    expect(second.playlistId).toBe("pl1");
    expect(await listAffinityPlaylists(owner._id)).toHaveLength(1);
  });

  it("keeps separate documents for different owners with the same users", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const s = settings([a._id, b._id]);
    const docA = await upsertAffinitySettings(a._id, s);
    const docB = await upsertAffinitySettings(b._id, s);
    expect(docA._id).not.toEqual(docB._id);
    expect((await findAffinityByKey(a._id, s.key))?._id).toEqual(docA._id);
  });

  it("finds by id only for the owner and tolerates malformed ids", async () => {
    const owner = await makeUser();
    const stranger = await makeUser();
    const doc = await upsertAffinitySettings(owner._id, settings([owner._id]));
    expect(
      (await findAffinityById(owner._id, doc._id.toString()))?._id,
    ).toEqual(doc._id);
    expect(await findAffinityById(stranger._id, doc._id.toString())).toBeNull();
    expect(await findAffinityById(owner._id, "not-an-id")).toBeNull();
  });

  it("lists and finds playlists for every member, not only the owner", async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const stranger = await makeUser();
    const s = settings([owner._id, member._id]);
    const doc = await upsertAffinitySettings(owner._id, s);
    expect((await listAffinityPlaylists(member._id)).map((d) => d._id)).toEqual(
      [doc._id],
    );
    expect(await listAffinityPlaylists(stranger._id)).toEqual([]);
    expect(
      (await findAffinityForMember(member._id, doc._id.toString()))?._id,
    ).toEqual(doc._id);
    expect(
      await findAffinityForMember(stranger._id, doc._id.toString()),
    ).toBeNull();
    expect(await findAffinityForMember(member._id, "nope")).toBeNull();
    expect((await findSharedAffinityByKey(member._id, s.key))?._id).toEqual(
      doc._id,
    );
  });

  it("prefers the member's own playlist, else the oldest, for a shared key", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const s = settings([a._id, b._id]);
    const docA = await upsertAffinitySettings(a._id, s);
    const docB = await upsertAffinitySettings(b._id, s);
    expect((await findSharedAffinityByKey(b._id, s.key))?._id).toEqual(
      docB._id,
    );
    const c = await makeUser();
    expect((await findSharedAffinityByKey(c._id, s.key))?._id).toEqual(
      docA._id,
    );
  });

  it("deletes once", async () => {
    const owner = await makeUser();
    const doc = await upsertAffinitySettings(owner._id, settings([owner._id]));
    expect(await deleteAffinityPlaylist(owner._id, doc._id.toString())).toBe(
      true,
    );
    expect(await deleteAffinityPlaylist(owner._id, doc._id.toString())).toBe(
      false,
    );
    expect(await deleteAffinityPlaylist(owner._id, "nope")).toBe(false);
  });

  it("lists only the owner's playlists, newest build first", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const older = await upsertAffinitySettings(
      owner._id,
      settings([owner._id]),
    );
    const newer = await upsertAffinitySettings(
      owner._id,
      settings([owner._id, other._id]),
    );
    await upsertAffinitySettings(other._id, settings([other._id]));
    await setAffinityState(older._id, { lastBuiltAt: new Date("2026-10-01") });
    await setAffinityState(newer._id, { lastBuiltAt: new Date("2026-10-08") });
    const list = await listAffinityPlaylists(owner._id);
    expect(list.map((d) => d._id)).toEqual([newer._id, older._id]);
  });
});

describe("SpotifyAPI affinity helpers", () => {
  it("sets name and description in one call", async () => {
    const put = vi.fn(async () => ({ data: null }));
    vi.spyOn(
      SpotifyAPI.prototype as unknown as { checkToken: () => unknown },
      "checkToken",
    ).mockResolvedValue({ put });
    await new SpotifyAPI("u").setPlaylistDetails("pl1", {
      name: "Tunelore A x B",
      description: "d",
    });
    expect(put).toHaveBeenCalledWith("/playlists/pl1", {
      data: { name: "Tunelore A x B", description: "d" },
    });
  });

  it("adds uris in chunks of 100", async () => {
    const post = vi.fn(async () => ({ data: null }));
    vi.spyOn(
      SpotifyAPI.prototype as unknown as { checkToken: () => unknown },
      "checkToken",
    ).mockResolvedValue({ post });
    const uris = Array.from({ length: 130 }, (_, i) => `spotify:track:t${i}`);
    await new SpotifyAPI("u").addTracksToPlaylist("pl1", uris);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenNthCalledWith(1, "/playlists/pl1/items", {
      data: { uris: uris.slice(0, 100) },
    });
    expect(post).toHaveBeenNthCalledWith(2, "/playlists/pl1/items", {
      data: { uris: uris.slice(100) },
    });
  });
});
