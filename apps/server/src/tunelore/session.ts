import type { Request, Response } from "express";
import { decode, sign } from "jsonwebtoken";

import { getPrivateData } from "../database/queries/privateData";
import { getWithDefault } from "../tools/env";
import { logger } from "../tools/logger";

/** Login lifetime when COOKIE_VALIDITY_MS is unset. */
export const DEFAULT_SESSION_VALIDITY = "30d";

export const SESSION_COOKIE = "token";

interface SessionClaims {
  iat?: number;
  exp?: number;
}

async function jwtKey(): Promise<string> {
  const privateData = await getPrivateData();
  if (!privateData?.jwtPrivateKey) {
    throw new Error("No private data found, cannot sign JWT");
  }
  return privateData.jwtPrivateKey;
}

/**
 * Milliseconds per unit, as the ms() package counts them (a year is 365.25
 * days). ms() itself is a transitive dependency of jsonwebtoken, so the
 * units it accepts are spelled out here rather than imported.
 */
const UNIT_MS: Record<string, number> = {
  ms: 1,
  msec: 1,
  msecs: 1,
  millisecond: 1,
  milliseconds: 1,
  s: 1000,
  sec: 1000,
  secs: 1000,
  second: 1000,
  seconds: 1000,
  m: 60_000,
  min: 60_000,
  mins: 60_000,
  minute: 60_000,
  minutes: 60_000,
  h: 3_600_000,
  hr: 3_600_000,
  hrs: 3_600_000,
  hour: 3_600_000,
  hours: 3_600_000,
  d: 86_400_000,
  day: 86_400_000,
  days: 86_400_000,
  w: 604_800_000,
  week: 604_800_000,
  weeks: 604_800_000,
  y: 31_557_600_000,
  year: 31_557_600_000,
  years: 31_557_600_000,
  yr: 31_557_600_000,
  yrs: 31_557_600_000,
};

const TIMESPAN = /^(\d+(?:\.\d+)?) *([a-z]+)$/i;

/** The timespan in milliseconds, or undefined when ms() could not read it. */
export function timespanMs(value: string): number | undefined {
  const match = TIMESPAN.exec(value.trim());
  if (!match) return undefined;
  const unit = UNIT_MS[match[2]!.toLowerCase()];
  return unit === undefined ? undefined : Number(match[1]) * unit;
}

/**
 * The login lifetime from COOKIE_VALIDITY_MS, which takes a timespan such as
 * "30d" or "12h". The unit is not optional: ms() reads a bare number as
 * milliseconds, so "86400" is 86.4 seconds and every idle user is logged out
 * within two minutes. Such a value is refused and the default used instead.
 */
export function sessionValidity(
  raw = getWithDefault("COOKIE_VALIDITY_MS", DEFAULT_SESSION_VALIDITY),
): string {
  const value = raw.trim();
  if (timespanMs(value) !== undefined) {
    return value;
  }
  logger.warn(
    `COOKIE_VALIDITY_MS is "${value}", which has no unit or is not a timespan. ` +
      `Using ${DEFAULT_SESSION_VALIDITY} instead. Write the unit, for example "7d" or "12h".`,
  );
  return DEFAULT_SESSION_VALIDITY;
}

/** Below this, a login is short enough that it looks like a mistake. */
const SHORT_SESSION_MS = 3_600_000;

/**
 * Report a suspicious login lifetime once, at startup, instead of leaving it
 * to be noticed as users being logged out.
 */
export function checkSessionValidity(
  raw = getWithDefault("COOKIE_VALIDITY_MS", DEFAULT_SESSION_VALIDITY),
): void {
  const value = sessionValidity(raw);
  const millis = timespanMs(value);
  if (millis !== undefined && millis < SHORT_SESSION_MS) {
    logger.warn(
      `COOKIE_VALIDITY_MS is "${value}": logins last under an hour, so users ` +
        `are sent back to the login page after that long without using the app.`,
    );
  }
}

/** Sign a login token for `userId`, valid for `sessionValidity()`. */
export async function signSessionToken(userId: string): Promise<string> {
  return sign({ userId }, await jwtKey(), {
    expiresIn: sessionValidity() as `${number}`,
  });
}

/**
 * Store the token in a cookie that lives as long as the token. Without
 * maxAge it would be a session cookie, which an installed iOS app drops
 * every time it is closed.
 */
export function setSessionCookie(
  req: Request,
  res: Response,
  token: string,
): void {
  const { iat, exp } = (decode(token) ?? {}) as SessionClaims;
  res.cookie(SESSION_COOKIE, token, {
    sameSite: "strict",
    httpOnly: true,
    secure: req.secure,
    ...(iat !== undefined && exp !== undefined
      ? { maxAge: (exp - iat) * 1000 }
      : {}),
  });
}

export async function issueSession(
  req: Request,
  res: Response,
  userId: string,
): Promise<void> {
  setSessionCookie(req, res, await signSessionToken(userId));
}

/**
 * True once a token has used half its lifetime. Renewing then keeps an
 * active user logged in, while an idle login still expires.
 */
export function shouldRenewSession(
  claims: SessionClaims,
  nowSeconds = Date.now() / 1000,
): boolean {
  const { iat, exp } = claims;
  if (iat === undefined || exp === undefined || exp <= iat) return false;
  return nowSeconds - iat >= (exp - iat) / 2;
}

/**
 * Express "trust proxy" value from TRUST_PROXY. The default trusts proxies
 * on private networks (Docker, a reverse proxy on the LAN), so req.secure
 * follows X-Forwarded-Proto and the login cookie gets the Secure flag.
 */
export function trustProxySetting(
  raw = getWithDefault("TRUST_PROXY", "loopback, linklocal, uniquelocal"),
): boolean | number | string {
  const value = raw.trim();
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}
