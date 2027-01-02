import { Types } from "mongoose";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { app } from "../../../src/app";
import {
  AlbumModel,
  ArtistModel,
  GlobalPreferencesModel,
  InfosModel,
  TrackModel,
} from "../../../src/database/Models";
import { HttpError } from "../../../src/tools/apis/queueHttpClient";
import { SpotifyAPI } from "../../../src/tools/apis/spotifyApi";
import { authCookie, makeUser, playTrack, useMemoryMongo } from "../helpers";

vi.mock("../../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));

useMemoryMongo();

const BASE = "/tunelore/affinity/playlists";
const MONTH = { type: "preset", name: "This month" };

function stubSpotify() {
  return {
    create: vi
      .spyOn(SpotifyAPI.prototype, "createPrivatePlaylist")
      .mockResolvedValue("pl1"),
    replace: vi
      .spyOn(SpotifyAPI.prototype, "replacePlaylist")
      .mockResolvedValue(),
    add: vi
      .spyOn(SpotifyAPI.prototype, "addTracksToPlaylist")
      .mockResolvedValue(),
    details: vi
      .spyOn(SpotifyAPI.prototype, "setPlaylistDetails")
      .mockResolvedValue(),
    cover: vi
      .spyOn(SpotifyAPI.prototype, "setPlaylistCover")
      .mockResolvedValue(),
    library: vi
      .spyOn(SpotifyAPI.prototype, "saveToLibrary")
      .mockResolvedValue(),
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

async function setup() {
  await GlobalPreferencesModel.create({ allowAffinity: true });
  const owner = await makeUser();
  const other = await makeUser();
  const cookie = await authCookie(owner._id.toString());
  return { owner, other, cookie };
}

async function sharedPlay(users: Types.ObjectId[]) {
  await TrackModel.create({
    id: "t1",
    name: "t1",
    artists: ["a1"],
    album: "al1",
  });
  await AlbumModel.create({ id: "al1", name: "Album" });
  await ArtistModel.create({ id: "a1", name: "Artist" });
  for (const user of users) {
    await playTrack(user, "t1", "a1", [new Date(Date.now() - 60_000)]);
  }
}

describe("affinity playlist routes", () => {
  it("creates the playlist and returns it", async () => {
    const { owner, other, cookie } = await setup();
    await sharedPlay([owner._id, other._id]);
    const spotify = stubSpotify();
    const res = await request(app)
      .post(BASE)
      .set("Cookie", cookie)
      .send({
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: "average",
      });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      playlistId: "pl1",
      name: `Tunelore ${owner.username} x ${other.username}`,
      nb: 50,
      mode: "average",
      lastTrackCount: 1,
      interval: MONTH,
    });
    expect(res.body.users).toEqual(
      expect.arrayContaining([
        { id: owner._id.toString(), username: owner.username },
        { id: other._id.toString(), username: other.username },
      ]),
    );
    expect(spotify.create).toHaveBeenCalledTimes(1);
  });

  it("updates the same playlist for the same users in another order", async () => {
    const { owner, other, cookie } = await setup();
    await sharedPlay([owner._id, other._id]);
    const spotify = stubSpotify();
    const first = await request(app)
      .post(BASE)
      .set("Cookie", cookie)
      .send({
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: "average",
      });
    const second = await request(app)
      .post(BASE)
      .set("Cookie", cookie)
      .send({
        userIds: [other._id.toString(), owner._id.toString()],
        interval: MONTH,
        mode: "minima",
      });
    expect(second.status).toBe(200);
    expect(second.body.id).toBe(first.body.id);
    expect(second.body.mode).toBe("minima");
    expect(spotify.create).toHaveBeenCalledTimes(1);
  });

  it.each([["000000000000000000000000"], ["nope"]])(
    "answers 400 for unknown user id %s without calling Spotify",
    async (id) => {
      const { cookie } = await setup();
      const spotify = stubSpotify();
      const res = await request(app)
        .post(BASE)
        .set("Cookie", cookie)
        .send({ userIds: [id], interval: MONTH, mode: "average" });
      expect(res.status).toBe(400);
      expect(spotify.replace).not.toHaveBeenCalled();
    },
  );

  it("answers 400 for an invalid body", async () => {
    const { other, cookie } = await setup();
    const res = await request(app)
      .post(BASE)
      .set("Cookie", cookie)
      .send({
        userIds: [other._id.toString()],
        interval: { type: "preset", name: "Forever" },
        mode: "average",
      });
    expect(res.status).toBe(400);
  });

  it("answers 422 when the users share no songs", async () => {
    const { other, cookie } = await setup();
    stubSpotify();
    const res = await request(app)
      .post(BASE)
      .set("Cookie", cookie)
      .send({
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: "minima",
      });
    expect(res.status).toBe(422);
    expect(res.body).toEqual({ reason: "no_tracks" });
  });

  it("answers 422 when only the owner played in the period", async () => {
    const { owner, other, cookie } = await setup();
    await sharedPlay([owner._id]);
    stubSpotify();
    const res = await request(app)
      .post(BASE)
      .set("Cookie", cookie)
      .send({
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: "average",
      });
    expect(res.status).toBe(422);
    expect(res.body).toEqual({ reason: "no_tracks" });
  });

  it("answers 409 while the same playlist is updating", async () => {
    const { owner, other, cookie } = await setup();
    await sharedPlay([owner._id, other._id]);
    const spotify = stubSpotify();
    let release!: () => void;
    spotify.replace.mockImplementationOnce(
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    const body = {
      userIds: [other._id.toString()],
      interval: MONTH,
      mode: "average",
    };
    const first = request(app).post(BASE).set("Cookie", cookie).send(body);
    const firstDone = first.then((r) => r);
    await vi.waitFor(() => expect(spotify.replace).toHaveBeenCalled());
    const second = await request(app)
      .post(BASE)
      .set("Cookie", cookie)
      .send(body);
    expect(second.status).toBe(409);
    release();
    expect((await firstDone).status).toBe(200);
  });

  it("maps Spotify errors to 400 with the Spotify status", async () => {
    const { owner, other, cookie } = await setup();
    await sharedPlay([owner._id, other._id]);
    const spotify = stubSpotify();
    spotify.replace.mockRejectedValueOnce(
      new HttpError({ status: 403, statusText: "Forbidden", body: "" }),
    );
    const res = await request(app)
      .post(BASE)
      .set("Cookie", cookie)
      .send({
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: "average",
      });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ spotifyStatus: 403 });
  });

  it("rebuilds with stored settings and hides playlists from non-members", async () => {
    const { owner, other, cookie } = await setup();
    await sharedPlay([owner._id, other._id]);
    const spotify = stubSpotify();
    const created = await request(app)
      .post(BASE)
      .set("Cookie", cookie)
      .send({
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: "average",
        nb: 10,
      });
    const rebuilt = await request(app)
      .post(`${BASE}/${created.body.id}/build`)
      .set("Cookie", cookie);
    expect(rebuilt.status).toBe(200);
    expect(rebuilt.body).toMatchObject({ id: created.body.id, nb: 10 });
    expect(spotify.replace).toHaveBeenCalledTimes(2);

    const stranger = await makeUser();
    const strangerCookie = await authCookie(stranger._id.toString());
    const foreign = await request(app)
      .post(`${BASE}/${created.body.id}/build`)
      .set("Cookie", strangerCookie);
    expect(foreign.status).toBe(404);
    expect(
      (await request(app).get(BASE).set("Cookie", strangerCookie)).body,
    ).toEqual([]);
  });

  it("shares the playlist with every member; members rebuild it as the creator", async () => {
    const { owner, other, cookie } = await setup();
    await sharedPlay([owner._id, other._id]);
    const spotify = stubSpotify();
    const created = await request(app)
      .post(BASE)
      .set("Cookie", cookie)
      .send({
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: "average",
        nb: 10,
      });
    expect(created.body).toMatchObject({
      mine: true,
      owner: { id: owner._id.toString(), username: owner.username },
    });

    const memberCookie = await authCookie(other._id.toString());
    const list = await request(app).get(BASE).set("Cookie", memberCookie);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({
      id: created.body.id,
      mine: false,
      owner: { id: owner._id.toString(), username: owner.username },
    });

    const writers: string[] = [];
    spotify.replace.mockImplementation(async function (this: unknown) {
      writers.push((this as { userId: string }).userId);
    });
    const rebuilt = await request(app)
      .post(`${BASE}/${created.body.id}/build`)
      .set("Cookie", memberCookie);
    expect(rebuilt.status).toBe(200);
    expect(rebuilt.body).toMatchObject({
      id: created.body.id,
      playlistId: "pl1",
      nb: 10,
      mine: false,
    });
    expect(writers).toEqual([owner._id.toString()]);
    expect(spotify.create).toHaveBeenCalledTimes(1);
  });

  it("rebuilds the shared playlist when a member saves the same users", async () => {
    const { owner, other, cookie } = await setup();
    await sharedPlay([owner._id, other._id]);
    const spotify = stubSpotify();
    const created = await request(app)
      .post(BASE)
      .set("Cookie", cookie)
      .send({
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: "average",
        nb: 10,
      });
    const memberCookie = await authCookie(other._id.toString());
    const saved = await request(app)
      .post(BASE)
      .set("Cookie", memberCookie)
      .send({
        userIds: [owner._id.toString()],
        interval: MONTH,
        mode: "minima",
        nb: 30,
      });
    expect(saved.status).toBe(200);
    // Only the creator changes settings; the member's save rebuilds.
    expect(saved.body).toMatchObject({
      id: created.body.id,
      mode: "average",
      nb: 10,
      mine: false,
    });
    expect(spotify.create).toHaveBeenCalledTimes(1);
    expect(
      (await request(app).get(BASE).set("Cookie", cookie)).body,
    ).toHaveLength(1);
  });

  it("lets only the creator forget a shared playlist", async () => {
    const { owner, other, cookie } = await setup();
    await sharedPlay([owner._id, other._id]);
    stubSpotify();
    const created = await request(app)
      .post(BASE)
      .set("Cookie", cookie)
      .send({
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: "average",
      });
    const memberCookie = await authCookie(other._id.toString());
    const del = await request(app)
      .delete(`${BASE}/${created.body.id}`)
      .set("Cookie", memberCookie);
    expect(del.status).toBe(404);
    expect(
      (await request(app).get(BASE).set("Cookie", memberCookie)).body,
    ).toHaveLength(1);
  });

  it("lists and forgets playlists without touching Spotify", async () => {
    const { owner, other, cookie } = await setup();
    await sharedPlay([owner._id, other._id]);
    stubSpotify();
    const created = await request(app)
      .post(BASE)
      .set("Cookie", cookie)
      .send({
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: "average",
      });
    const list = await request(app).get(BASE).set("Cookie", cookie);
    expect(list.body.map((p: { id: string }) => p.id)).toEqual([
      created.body.id,
    ]);
    const unfollow = vi.spyOn(SpotifyAPI.prototype, "setPlaylistDetails");
    unfollow.mockClear();
    const del = await request(app)
      .delete(`${BASE}/${created.body.id}`)
      .set("Cookie", cookie);
    expect(del.status).toBe(204);
    expect(unfollow).not.toHaveBeenCalled();
    expect((await request(app).get(BASE).set("Cookie", cookie)).body).toEqual(
      [],
    );
    const again = await request(app)
      .delete(`${BASE}/${created.body.id}`)
      .set("Cookie", cookie);
    expect(again.status).toBe(404);
  });

  it("lets the creator paste an invite link that every member sees", async () => {
    const { owner, other, cookie } = await setup();
    await sharedPlay([owner._id, other._id]);
    stubSpotify();
    const created = await request(app)
      .post(BASE)
      .set("Cookie", cookie)
      .send({
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: "average",
      });
    expect(created.body.invite).toBeNull();
    const url = "https://open.spotify.com/playlist/pl1?si=a&pt=b";
    const invite = `${BASE}/${created.body.id}/invite`;

    const set = await request(app)
      .put(invite)
      .set("Cookie", cookie)
      .send({ url });
    expect(set.status).toBe(200);
    expect(set.body.invite).toMatchObject({ url, expired: false });

    const memberCookie = await authCookie(other._id.toString());
    const list = await request(app).get(BASE).set("Cookie", memberCookie);
    expect(list.body[0].invite).toMatchObject({ url, expired: false });

    const byMember = await request(app)
      .put(invite)
      .set("Cookie", memberCookie)
      .send({ url });
    expect(byMember.status).toBe(404);

    const wrong = await request(app)
      .put(invite)
      .set("Cookie", cookie)
      .send({ url: "https://open.spotify.com/playlist/other" });
    expect(wrong.status).toBe(400);
    expect(wrong.body).toEqual({ reason: "invalid_invite" });

    const cleared = await request(app)
      .put(invite)
      .set("Cookie", cookie)
      .send({ url: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.invite).toBeNull();
  });

  it("is refused when affinity is disabled", async () => {
    const { other, cookie } = await setup();
    await GlobalPreferencesModel.updateMany({}, { allowAffinity: false });
    const res = await request(app)
      .post(BASE)
      .set("Cookie", cookie)
      .send({
        userIds: [other._id.toString()],
        interval: MONTH,
        mode: "average",
      });
    // 403, not 401: a 401 makes the client log the user out.
    expect(res.status).toBe(403);
  });

  it("POST /spotify/playlist/create follows the same switch and includes the user", async () => {
    const { owner, other, cookie } = await setup();
    await sharedPlay([owner._id, other._id]);
    const add = vi
      .spyOn(SpotifyAPI.prototype, "createPlaylist")
      .mockResolvedValue();
    const create = () =>
      request(app)
        .post("/spotify/playlist/create")
        .set("Cookie", cookie)
        .send({
          type: "affinity",
          name: "Ours",
          nb: 10,
          userIds: [other._id.toString()],
          interval: { start: Date.now() - 86_400_000, end: Date.now() },
          mode: "average",
        });
    const plays = vi.spyOn(InfosModel, "aggregate");
    expect((await create()).status).toBe(204);
    expect(add).toHaveBeenCalledWith("Ours", ["t1"]);
    expect(JSON.stringify(plays.mock.calls[0])).toContain(owner._id.toString());
    add.mockClear();
    await GlobalPreferencesModel.updateMany({}, { allowAffinity: false });
    expect((await create()).status).toBe(403);
    expect(add).not.toHaveBeenCalled();
  });
});
