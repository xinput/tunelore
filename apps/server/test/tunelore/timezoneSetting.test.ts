import request from "supertest";
import { expect, it, vi } from "vitest";

import { app } from "../../src/app";
import { UserModel } from "../../src/database/Models";
import { userTimezone } from "../../src/tunelore/wrapped/period";
import { authCookie, makeUser, useMemoryMongo } from "./helpers";

vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));

useMemoryMongo();

it("POST /settings accepts real timezones only", async () => {
  const user = await makeUser();
  const cookie = await authCookie(user._id.toString());
  const save = (timezone: unknown) =>
    request(app).post("/settings").set("Cookie", cookie).send({ timezone });
  expect((await save("foo")).status).toBe(400);
  expect((await save("")).status).toBe(400);
  expect((await save("Asia/Tokyo")).status).toBe(200);
  expect((await UserModel.findById(user._id))?.settings.timezone).toBe(
    "Asia/Tokyo",
  );
  expect((await save(null)).status).toBe(200);
});

it("userTimezone ignores a bad zone stored earlier", async () => {
  const user = await makeUser();
  const settings = { ...user.settings, timezone: "foo" };
  expect(userTimezone({ settings })).toBe(
    userTimezone({ settings: { ...settings, timezone: undefined } }),
  );
});
