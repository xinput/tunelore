import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { app } from "../../src/app";
import { PushPromptModel } from "../../src/tunelore/models";
import { authCookie, makeUser, useMemoryMongo } from "./helpers";

// web-push 4 is ESM with named exports only (no default export).
vi.mock("web-push", () => ({
  generateVAPIDKeys: vi.fn(() => ({ publicKey: "pub", privateKey: "priv" })),
  setVapidDetails: vi.fn(),
  sendNotification: vi.fn(),
}));
vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));

useMemoryMongo();

async function login() {
  const user = await makeUser();
  return { user, cookie: await authCookie(user._id.toString()) };
}

describe("push prompt", () => {
  it("returns null for a device that has never answered", async () => {
    const { cookie } = await login();
    const res = await request(app)
      .get("/tunelore/push/prompt?deviceId=dev1")
      .set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ decision: null });
  });

  it("round-trips a decision", async () => {
    const { cookie } = await login();
    await request(app)
      .post("/tunelore/push/prompt")
      .set("Cookie", cookie)
      .send({ deviceId: "dev1", decision: "declined" })
      .expect(204);
    const res = await request(app)
      .get("/tunelore/push/prompt?deviceId=dev1")
      .set("Cookie", cookie);
    expect(res.body).toEqual({ decision: "declined" });
  });

  it("updates instead of duplicating", async () => {
    const { user, cookie } = await login();
    for (const decision of ["declined", "enabled"]) {
      await request(app)
        .post("/tunelore/push/prompt")
        .set("Cookie", cookie)
        .send({ deviceId: "dev1", decision })
        .expect(204);
    }
    expect(await PushPromptModel.countDocuments({ userId: user._id })).toBe(1);
    const res = await request(app)
      .get("/tunelore/push/prompt?deviceId=dev1")
      .set("Cookie", cookie);
    expect(res.body).toEqual({ decision: "enabled" });
  });

  // Review Focus 4: one browser profile, two accounts.
  it("keeps one user's decision out of another's", async () => {
    const a = await login();
    const b = await login();
    await request(app)
      .post("/tunelore/push/prompt")
      .set("Cookie", b.cookie)
      .send({ deviceId: "shared", decision: "declined" })
      .expect(204);
    const res = await request(app)
      .get("/tunelore/push/prompt?deviceId=shared")
      .set("Cookie", a.cookie);
    expect(res.body).toEqual({ decision: null });
  });

  // Review Focus 5.
  it.each([
    ["empty", ""],
    ["10000 characters", "x".repeat(10_000)],
  ])("rejects a deviceId that is %s", async (_label, deviceId) => {
    const { cookie } = await login();
    await request(app)
      .post("/tunelore/push/prompt")
      .set("Cookie", cookie)
      .send({ deviceId, decision: "enabled" })
      .expect(400);
    expect(await PushPromptModel.countDocuments({})).toBe(0);
  });

  // Review Focus 5 for the read side: the GET's query schema caps deviceId
  // exactly as the POST's body schema does.
  it.each([
    ["empty", ""],
    ["10000 characters", "x".repeat(10_000)],
  ])("rejects a GET for a deviceId that is %s", async (_label, deviceId) => {
    const { cookie } = await login();
    await request(app)
      .get("/tunelore/push/prompt")
      .query({ deviceId })
      .set("Cookie", cookie)
      .expect(400);
  });

  it("rejects an unknown decision", async () => {
    const { cookie } = await login();
    await request(app)
      .post("/tunelore/push/prompt")
      .set("Cookie", cookie)
      .send({ deviceId: "dev1", decision: "maybe" })
      .expect(400);
  });
});
