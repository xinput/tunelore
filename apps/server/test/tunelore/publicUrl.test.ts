import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { app } from "../../src/app";
import {
  isPublicAddress,
  isPublicUrl,
  ntfyUrlError,
} from "../../src/tunelore/publicUrl";
import { authCookie, makeUser, useMemoryMongo } from "./helpers";

vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));

useMemoryMongo();

describe("isPublicAddress", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.20.0.5",
    "192.168.1.5",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "fd00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:c0a8:105",
  ])("refuses %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(["1.1.1.1", "159.69.0.1", "2606:4700:4700::1111"])(
    "allows %s",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );

  it("refuses a value that is not an address", () => {
    expect(isPublicAddress("ntfy.sh")).toBe(false);
  });
});

describe("isPublicUrl", () => {
  it("checks IP literals without a lookup", async () => {
    expect(await isPublicUrl("http://192.168.1.5:8080")).toBe(false);
    expect(await isPublicUrl("http://[::1]/")).toBe(false);
    expect(await isPublicUrl("http://[::ffff:127.0.0.1]/")).toBe(false);
    expect(await isPublicUrl("http://[::ffff:1.1.1.1]/")).toBe(true);
    expect(await isPublicUrl("https://1.1.1.1")).toBe(true);
  });

  it("refuses localhost and hosts that do not resolve", async () => {
    expect(await isPublicUrl("http://localhost:2586")).toBe(false);
    expect(await isPublicUrl("https://does-not-exist.invalid")).toBe(false);
    expect(await isPublicUrl("not a url")).toBe(false);
  });
});

describe("ntfyUrlError", () => {
  it("lets an admin use a private ntfy server", async () => {
    const admin = await makeUser({ admin: true });
    expect(await ntfyUrlError(admin._id, "http://192.168.1.5")).toBeNull();
  });

  it("refuses a private ntfy server for other users", async () => {
    const user = await makeUser();
    expect(await ntfyUrlError(user._id, "http://192.168.1.5")).toBe(
      "NTFY_URL_NOT_PUBLIC",
    );
    expect(await ntfyUrlError(user._id, "https://1.1.1.1")).toBeNull();
  });
});

describe("PUT /tunelore/settings", () => {
  const patch = { ntfy: { url: "http://10.0.0.2:2586", topic: "t" } };

  it("answers 400 for a private ntfy url from a non-admin", async () => {
    const user = await makeUser();
    const res = await request(app)
      .put("/tunelore/settings")
      .set("Cookie", await authCookie(user._id.toString()))
      .send(patch);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ code: "NTFY_URL_NOT_PUBLIC" });
  });

  it("saves a private ntfy url for an admin", async () => {
    const admin = await makeUser({ admin: true });
    const res = await request(app)
      .put("/tunelore/settings")
      .set("Cookie", await authCookie(admin._id.toString()))
      .send(patch);

    expect(res.status).toBe(200);
    expect(res.body.settings.ntfy.url).toBe("http://10.0.0.2:2586");
  });
});
