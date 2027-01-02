import type { Types } from "mongoose";
import * as webpush from "web-push";

import { get } from "../tools/env";
import { logger } from "../tools/logger";
import type { Notifier } from "./alerts";
import {
  GlobalModel,
  PushSubscriptionModel,
  getGlobal,
  type AlertKind,
  type Release,
  type TlEvent,
  type TlSettings,
  type PushSubscription,
} from "./models";
import { isPublicUrl, ntfyUrlError } from "./publicUrl";
import { getSettings } from "./settings";

// Consumed by the client service worker (sw.js); keep the shape stable.
export type PushPayload = {
  title: string;
  body: string;
  image?: string;
  url?: string;
  uri?: string;
  tag: string;
};

export const BURST_LIMIT = 5;

const RELEASE_LABEL = { album: "album", single: "single", ep: "EP" } as const;

function vapidSubject(): string {
  const endpoint = get("CLIENT_ENDPOINT");
  if (typeof endpoint === "string" && endpoint.startsWith("https://")) {
    return new URL(endpoint).origin;
  }
  return "mailto:tunelore@localhost";
}

export function clientUrl(path: string): string {
  const endpoint = (get("CLIENT_ENDPOINT") ?? "").replace(/\/+$/, "");
  return `${endpoint}${path}`;
}

export async function initVapid(): Promise<string> {
  let g = await getGlobal();
  if (!g.vapidPublicKey || !g.vapidPrivateKey) {
    const keys = webpush.generateVAPIDKeys();
    // Conditional write: only the first concurrent caller wins.
    await GlobalModel.updateOne(
      {
        singleton: "global",
        $or: [{ vapidPublicKey: "" }, { vapidPublicKey: null }],
      },
      {
        $set: {
          vapidPublicKey: keys.publicKey,
          vapidPrivateKey: keys.privateKey,
        },
      },
    );
    g = await getGlobal();
  }
  webpush.setVapidDetails(vapidSubject(), g.vapidPublicKey, g.vapidPrivateKey);
  return g.vapidPublicKey;
}

export function releasePayload(r: Release): PushPayload {
  return {
    title: `New ${RELEASE_LABEL[r.type]}: ${r.artistName} – ${r.title}`,
    body: "",
    ...(r.coverUrl ? { image: r.coverUrl } : {}),
    uri: r.spotifyUri,
    url: r.spotifyUrl,
    tag: r.id,
  };
}

export function eventPayload(e: TlEvent): PushPayload {
  const date = new Date(e.datetime).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const url = e.ticketUrl ?? e.eventUrl;
  return {
    title: `${e.artistName} @ ${e.venueCity}`,
    body: `${date} · ${e.venueName}`,
    ...(url ? { url } : {}),
    ...(e.thumbUrl ? { image: e.thumbUrl } : {}),
    tag: e.id,
  };
}

export function summaryPayload(kind: AlertKind, n: number): PushPayload {
  const release = kind === "release";
  return {
    title: `${n} new ${release ? "releases" : "concerts"}`,
    body: "Open Tunelore to see them",
    url: clientUrl(release ? "/releases" : "/concerts"),
    tag: `summary-${kind}`,
  };
}

/** A hung push service must not hold the sync lock forever. */
const PUSH_TIMEOUT_MS = 10_000;

/**
 * web-push only times out an idle socket; an answer that trickles in would
 * still take forever, so the whole request has a limit as well.
 */
async function sendWithin(
  sub: PushSubscription,
  body: string,
  ms = PUSH_TIMEOUT_MS,
): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      webpush.sendNotification(
        { endpoint: sub.endpoint, keys: sub.keys },
        body,
        { timeout: ms },
      ),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`push service gave no answer in ${ms} ms`)),
          ms,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Devices reached and not reached; subscriptions that are gone do not count. */
async function pushToDevices(
  userId: Types.ObjectId | string,
  payload: PushPayload,
): Promise<{ delivered: number; failed: number }> {
  const subs = await PushSubscriptionModel.find({ userId }).lean();
  const body = JSON.stringify(payload);
  let delivered = 0;
  let failed = 0;
  for (const sub of subs) {
    try {
      // Checked again: the host may resolve to another address by now
      if (!(await isPublicUrl(sub.endpoint))) {
        throw new Error("push endpoint is not a public address");
      }
      await sendWithin(sub, body);
      delivered += 1;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 410 || status === 404) {
        await PushSubscriptionModel.deleteOne({ endpoint: sub.endpoint });
      } else {
        failed += 1;
        logger.error(`Tunelore: web push failed for ${userId}`, e);
      }
    }
  }
  return { delivered, failed };
}

/** The number of devices reached. */
export async function sendPush(
  userId: Types.ObjectId | string,
  payload: PushPayload,
): Promise<number> {
  return (await pushToDevices(userId, payload)).delivered;
}

/**
 * HTTP header values must be Latin-1. Percent-encode a URL that is not;
 * decoding first keeps already-encoded parts from being encoded twice.
 */
function headerUrl(u: string): string {
  if (![...u].some((c) => c.codePointAt(0)! > 0xff)) {
    return u;
  }
  try {
    return encodeURI(decodeURI(u));
  } catch {
    return encodeURI(u);
  }
}

/** Throws on a failed request; callers decide how to report it. */
export async function sendNtfy(
  settings: TlSettings,
  payload: PushPayload,
  kind: AlertKind | "health" = "release",
): Promise<void> {
  const { url, topic } = settings.ntfy;
  if (!url || !topic) {
    return;
  }
  // Checked again at send time: the host may resolve elsewhere by now.
  const urlError = await ntfyUrlError(settings.userId, url);
  if (urlError) {
    throw new Error(`ntfy url refused: ${urlError}`);
  }
  const click = payload.uri ?? payload.url;
  const headers: Record<string, string> = {
    Tags:
      kind === "health"
        ? "warning"
        : kind === "event"
          ? "microphone"
          : "musical_note",
    "Content-Type": "text/plain",
  };
  // ntfy replaces an empty message with "triggered", so a title-only
  // payload is sent as the message itself.
  if (payload.body) {
    headers.Title = `=?UTF-8?B?${Buffer.from(payload.title, "utf8").toString("base64")}?=`;
  }
  if (click) {
    headers.Click = headerUrl(click);
  }
  if (payload.image) {
    headers.Attach = headerUrl(payload.image);
  }
  const res = await fetch(`${url.replace(/\/+$/, "")}/${topic}`, {
    method: "POST",
    headers,
    body: payload.body || payload.title,
    // A hung ntfy server must not hold the sync lock forever.
    signal: AbortSignal.timeout(10_000),
    // A redirect could point to an internal host.
    redirect: "error",
  });
  if (!res.ok) {
    throw new Error(`ntfy responded ${res.status}`);
  }
}

/**
 * Sends the items over every channel the user has. Throws when channels were
 * tried and none took any item, so the caller sends them again later. After a
 * partial success it does not: a retry would repeat what did arrive.
 */
export const notify: Notifier = async (userId, kind, items) => {
  const settings = await getSettings(userId);
  const hasNtfy = Boolean(settings.ntfy.url && settings.ntfy.topic);
  const payloads =
    items.length > BURST_LIMIT
      ? [summaryPayload(kind, items.length)]
      : items.map((i) =>
          kind === "release"
            ? releasePayload(i as Release)
            : eventPayload(i as TlEvent),
        );
  let delivered = 0;
  let failed = 0;
  for (const payload of payloads) {
    const [push, ntfy] = await Promise.allSettled([
      pushToDevices(userId, payload),
      sendNtfy(settings, payload, kind),
    ]);
    if (push.status === "fulfilled") {
      delivered += push.value.delivered;
      failed += push.value.failed;
    } else {
      failed += 1;
      logger.error(`Tunelore: push failed for ${userId}`, push.reason);
    }
    if (ntfy.status === "rejected") {
      failed += 1;
      logger.error(`Tunelore: ntfy failed for ${userId}`, ntfy.reason);
    } else if (hasNtfy) {
      delivered += 1;
    }
  }
  if (failed > 0 && delivered === 0) {
    throw new Error(`no ${kind} alert reached ${userId}`);
  }
};

export async function sendTest(
  userId: Types.ObjectId | string,
): Promise<{ push: number; ntfy: boolean }> {
  const payload: PushPayload = {
    title: "Tunelore",
    body: "Test notification — push is working!",
    tag: "test",
  };
  const settings = await getSettings(userId);
  const configured = Boolean(settings.ntfy.url && settings.ntfy.topic);
  const [push, ntfy] = await Promise.allSettled([
    sendPush(userId, payload),
    sendNtfy(settings, payload),
  ]);
  if (push.status === "rejected") {
    logger.error(`Tunelore: test push failed for ${userId}`, push.reason);
  }
  if (ntfy.status === "rejected") {
    logger.error(`Tunelore: test ntfy failed for ${userId}`, ntfy.reason);
  }
  return {
    push: push.status === "fulfilled" ? push.value : 0,
    ntfy: configured && ntfy.status === "fulfilled",
  };
}
