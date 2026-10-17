import express from "express";
import { decode, sign } from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";

import { app } from "../../src/app";
import { PrivateDataModel } from "../../src/database/Models";
import {
  createPrivateData,
  getPrivateData,
} from "../../src/database/queries/privateData";
import {
  issueSession,
  shouldRenewSession,
  signSessionToken,
  trustProxySetting,
} from "../../src/tunelore/session";
import { makeUser, useMemoryMongo } from "./helpers";

vi.mock("../../src/tools/logger", () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  LogLevelAccepts: vi.fn(() => false),
}));

useMemoryMongo();

afterEach(() => {
  vi.restoreAllMocks();
});

const DAY = 24 * 60 * 60;

async function jwtKey(): Promise<string> {
  if (!(await getPrivateData())) {
    await createPrivateData();
  }
  return (await getPrivateData())!.jwtPrivateKey;
}

/** Token for `userId` issued `ageDays` ago with a lifetime of `days`. */
async function tokenCookie(
  userId: string,
  ageDays: number,
  days = 30,
): Promise<string> {
  const iat = Math.floor(Date.now() / 1000) - ageDays * DAY;
  const token = sign({ userId, iat }, await jwtKey(), {
    expiresIn: `${days}d`,
  });
  return `token=${token}`;
}

function sessionCookie(res: request.Response): string | undefined {
  const cookies = res.headers["set-cookie"] as unknown as string[] | undefined;
  return cookies?.find((c) => c.startsWith("token="));
}

describe("shouldRenewSession", () => {
  it("renews once half the lifetime is used", () => {
    expect(shouldRenewSession({ iat: 0, exp: 100 }, 49)).toBe(false);
    expect(shouldRenewSession({ iat: 0, exp: 100 }, 50)).toBe(true);
  });

  it("never renews a token without iat or exp", () => {
    expect(shouldRenewSession({ exp: 100 }, 99)).toBe(false);
    expect(shouldRenewSession({ iat: 0 }, 99)).toBe(false);
  });
});

describe("trustProxySetting", () => {
  it("trusts private networks by default", () => {
    expect(trustProxySetting()).toBe("loopback, linklocal, uniquelocal");
  });

  it("parses booleans and hop counts", () => {
    expect(trustProxySetting("true")).toBe(true);
    expect(trustProxySetting("false")).toBe(false);
    expect(trustProxySetting(" 2 ")).toBe(2);
    expect(trustProxySetting("10.0.0.1")).toBe("10.0.0.1");
  });
});

describe("login token", () => {
  it("lasts 30 days by default", async () => {
    await jwtKey();
    const claims = decode(await signSessionToken("u1")) as {
      iat: number;
      exp: number;
    };
    expect(claims.exp - claims.iat).toBe(30 * DAY);
  });

  it("is stored in a cookie that lives as long as the token", async () => {
    await jwtKey();
    const mini = express();
    mini.get("/", async (req, res) => {
      await issueSession(req, res, "u1");
      res.end();
    });

    const res = await request(mini).get("/");

    const cookie = sessionCookie(res);
    expect(cookie).toContain(`Max-Age=${30 * DAY}`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
  });
});

describe("sliding login", () => {
  it("keeps a fresh token as is", async () => {
    const user = await makeUser();
    const res = await request(app)
      .get("/tunelore/settings")
      .set("Cookie", await tokenCookie(user._id.toString(), 1));

    expect(res.status).toBe(200);
    expect(sessionCookie(res)).toBeUndefined();
  });

  it("renews a token past half its lifetime", async () => {
    const user = await makeUser();
    const res = await request(app)
      .get("/tunelore/settings")
      .set("Cookie", await tokenCookie(user._id.toString(), 20));

    expect(res.status).toBe(200);
    const cookie = sessionCookie(res);
    expect(cookie).toBeDefined();
    const token = cookie!.split(";")[0]!.slice("token=".length);
    const claims = decode(token) as { userId: string; iat: number };
    expect(claims.userId).toBe(user._id.toString());
    expect(Date.now() / 1000 - claims.iat).toBeLessThan(60);
  });

  it("marks the renewed cookie Secure behind an HTTPS proxy", async () => {
    const user = await makeUser();
    const res = await request(app)
      .get("/tunelore/settings")
      .set("X-Forwarded-Proto", "https")
      .set("Cookie", await tokenCookie(user._id.toString(), 20));

    expect(sessionCookie(res)).toContain("Secure");
  });

  it("answers 401 for an expired token", async () => {
    const user = await makeUser();
    const res = await request(app)
      .get("/tunelore/settings")
      .set("Cookie", await tokenCookie(user._id.toString(), 31));

    expect(res.status).toBe(401);
  });

  it("answers 401 for a token with a malformed user id", async () => {
    const token = sign({ userId: "not-an-id" }, await jwtKey());
    const res = await request(app)
      .get("/tunelore/settings")
      .set("Cookie", `token=${token}`);

    expect(res.status).toBe(401);
  });

  it("answers 500, not 401, when the database fails", async () => {
    const user = await makeUser();
    const cookie = await tokenCookie(user._id.toString(), 1);
    vi.spyOn(PrivateDataModel, "findOne").mockImplementation(() => {
      throw new Error("connection lost");
    });

    const res = await request(app)
      .get("/tunelore/settings")
      .set("Cookie", cookie);

    expect(res.status).toBe(500);
  });
});
