import { describe, expect, it, vi } from "vitest";

import { UserModel } from "../../src/database/Models";
import { avatarUrlOf, backfillAvatars } from "../../src/tunelore/avatars";
import { makeUser, useMemoryMongo } from "./helpers";

useMemoryMongo();

const image = (width: number) => ({
  url: `https://i.scdn.co/image/${width}`,
  width,
  height: width,
});

describe("avatarUrlOf", () => {
  it("takes the smallest picture that is still sharp", () => {
    expect(avatarUrlOf({ images: [image(300), image(64)] })).toBe(
      "https://i.scdn.co/image/300",
    );
    expect(avatarUrlOf({ images: [image(640), image(96), image(64)] })).toBe(
      "https://i.scdn.co/image/96",
    );
  });

  it("falls back to the largest picture when none is sharp", () => {
    expect(avatarUrlOf({ images: [image(32), image(64)] })).toBe(
      "https://i.scdn.co/image/64",
    );
  });

  it("is null without a picture", () => {
    expect(avatarUrlOf({ images: [] })).toBeNull();
    expect(avatarUrlOf({})).toBeNull();
  });
});

describe("backfillAvatars", () => {
  it("asks Spotify once for users without a stored avatar", async () => {
    const old = await makeUser();
    const none = await makeUser();
    await makeUser({ avatarUrl: "https://i.scdn.co/image/known" });
    const fetchMe = vi.fn(async (id: string) => ({
      id,
      display_name: id,
      images: id === old._id.toString() ? [image(300)] : [],
    }));

    await backfillAvatars(fetchMe);
    expect(fetchMe).toHaveBeenCalledTimes(2);
    expect((await UserModel.findById(old._id).lean())?.avatarUrl).toBe(
      "https://i.scdn.co/image/300",
    );
    expect((await UserModel.findById(none._id).lean())?.avatarUrl).toBeNull();

    await backfillAvatars(fetchMe);
    expect(fetchMe).toHaveBeenCalledTimes(2);
  });

  it("tries a failed user again on the next start", async () => {
    const user = await makeUser();
    await backfillAvatars(async () => {
      throw new Error("invalid_client");
    });
    expect(
      (await UserModel.findById(user._id).lean())?.avatarUrl,
    ).toBeUndefined();
  });
});
