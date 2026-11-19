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

/** A timespan ms() understands, such as "7d", "12h" or "2 weeks". */
const TIMESPAN =
  /^\d+(?:\.\d+)? *(?:ms|milliseconds?|msecs?|s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?|y|yrs?|years?)$/i;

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
  if (TIMESPAN.test(value)) {
    return value;
  }
  logger.warn(
    `COOKIE_VALIDITY_MS is "${value}", which has no unit or is not a timespan. ` +
      `Using ${DEFAULT_SESSION_VALIDITY} instead. Write the unit, for example "7d" or "12h".`,
  );
  return DEFAULT_SESSION_VALIDITY;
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
