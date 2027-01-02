import { Router } from "express";
import { z } from "zod";

import {
  createUser,
  getUserCount,
  getUserFromField,
  storeInUser,
} from "../database";
import { HttpError } from "../tools/apis/queueHttpClient";
import { SpotifyMe } from "../tools/apis/spotifyApi";
import { get } from "../tools/env";
import { logger } from "../tools/logger";
import {
  logged,
  validate,
  withGlobalPreferences,
  withHttpClient,
} from "../tools/middleware";
import { spotifyProvider } from "../tools/oauth/Provider";
import { GlobalPreferencesRequest, SpotifyRequest } from "../tools/types";
import { avatarUrlOf } from "../tunelore/avatars";
import { issueSession } from "../tunelore/session";

export const router = Router();

const OAUTH_COOKIE_NAME = "oauth";
const spotifyCallbackOAuthCookie = z.object({ state: z.string() });
type OAuthCookie = z.infer<typeof spotifyCallbackOAuthCookie>;

let warnedOfflineInProduction = false;

/** OFFLINE_DEV_ID logs anyone in without Spotify, so never in production. */
export function offlineDevId(): string | undefined {
  const id = get("OFFLINE_DEV_ID");
  if (!id || get("NODE_ENV") !== "production") return id;
  if (!warnedOfflineInProduction) {
    warnedOfflineInProduction = true;
    logger.warn("OFFLINE_DEV_ID is ignored because NODE_ENV is production");
  }
  return undefined;
}

router.get("/spotify", async (req, res) => {
  const isOffline = offlineDevId();
  if (isOffline) {
    await issueSession(req, res, isOffline);
    res.status(204).end();
    return;
  }
  const { url, state } = await spotifyProvider.getRedirect();
  const oauthCookie: OAuthCookie = { state };

  res.cookie(OAUTH_COOKIE_NAME, oauthCookie, {
    sameSite: "lax",
    httpOnly: true,
    secure: req.secure,
  });

  res.redirect(url);
});

const spotifyCallback = z.object({ code: z.string(), state: z.string() });
/** Spotify's answer when the user presses Cancel. */
const spotifyRefusal = z.object({ error: z.string() });

router.get("/spotify/callback", withGlobalPreferences, async (req, res) => {
  const { query, globalPreferences } = req as GlobalPreferencesRequest;
  if (spotifyRefusal.safeParse(query).success) {
    res.clearCookie(OAUTH_COOKIE_NAME);
    return res.redirect(get("CLIENT_ENDPOINT"));
  }
  const { code, state } = validate(query, spotifyCallback);
  let target = get("CLIENT_ENDPOINT");

  try {
    const cookie = spotifyCallbackOAuthCookie.parse(
      req.cookies[OAUTH_COOKIE_NAME],
    );

    if (state !== cookie.state) {
      throw new Error("State does not match");
    }

    const infos = await spotifyProvider.exchangeCode(code, cookie.state);

    const client = spotifyProvider.getHttpClient(infos.accessToken);
    const { data: spotifyMe } = await client.get<SpotifyMe>("/me", {
      priority: "high",
      // Tunelore: log in even while a long 429 blocks other Spotify calls.
      ignoreBlock: true,
    });
    let user = await getUserFromField("spotifyId", spotifyMe.id, false);
    if (!user) {
      if (!globalPreferences.allowRegistrations) {
        return res.redirect(`${get("CLIENT_ENDPOINT")}/registrations-disabled`);
      }
      const nbUsers = await getUserCount();
      user = await createUser(
        spotifyMe.display_name,
        spotifyMe.id,
        nbUsers === 0,
      );
    }
    await storeInUser("_id", user._id, {
      ...infos,
      // Tunelore: keep the avatar current with every login.
      avatarUrl: avatarUrlOf(spotifyMe),
    });
    await issueSession(req, res, user._id.toString());
  } catch (e) {
    logger.error(e);
    // Tunelore: tell the user Spotify is limiting the app instead of silently
    // landing back on the login page.
    if (e instanceof HttpError && e.status === 429) {
      target = `${get("CLIENT_ENDPOINT")}/spotify-busy`;
      if (e.retryAfterMs) {
        const until = new Date(Date.now() + e.retryAfterMs).toISOString();
        target += `?until=${encodeURIComponent(until)}`;
      }
    }
  } finally {
    res.clearCookie(OAUTH_COOKIE_NAME);
  }
  return res.redirect(target);
});

router.get("/spotify/me", logged, withHttpClient, async (req, res) => {
  const { client } = req as SpotifyRequest;

  try {
    const me = await client.me();
    res.status(200).send(me);
  } catch (e) {
    logger.error(e);
    res.status(500).send({ code: "SPOTIFY_ERROR" });
  }
});
