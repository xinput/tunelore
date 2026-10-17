import type { Request, Response } from "express";
import { decode, sign } from "jsonwebtoken";

import { getPrivateData } from "../database/queries/privateData";
import { getWithDefault } from "../tools/env";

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
 * Sign a login token for `userId`. COOKIE_VALIDITY_MS takes a timespan such
 * as "30d" or "12h"; a bare number is read as milliseconds ("3600" is 3.6 s).
 */
export async function signSessionToken(userId: string): Promise<string> {
  return sign({ userId }, await jwtKey(), {
    expiresIn: getWithDefault(
      "COOKIE_VALIDITY_MS",
      DEFAULT_SESSION_VALIDITY,
    ) as `${number}`,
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
