import { logger } from "../../tools/logger";
import { getTuneloreEnv } from "../env";
import { GlobalModel, getGlobal, type TlEvent } from "../models";
import type { WatchedArtist } from "./geo";
import { parseCoord, pickThumbUrl } from "./thumb";
import { PROVIDER_TIMEOUT_MS } from "./timeout";

const JAMBASE_API = "https://api.data.jambase.com/v3/events";
export const JAMBASE_MONTHLY_LIMIT = 990;

/* oxlint-disable @typescript-eslint/no-explicit-any */
type JambaseEvent = any;

/** Billing period start (the 28th) as `YYYY-MM-28`, in local time. */
export function jambaseBillingPeriod(now = new Date()): string {
  let year = now.getFullYear();
  let month = now.getMonth() + 1;
  if (now.getDate() < 28) {
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return `${year}-${String(month).padStart(2, "0")}-28`;
}

/** Atomically reserve one JamBase request; false when the monthly limit is reached. */
export async function takeJambaseQuota(now = new Date()): Promise<boolean> {
  const period = jambaseBillingPeriod(now);
  await getGlobal();
  await GlobalModel.updateOne(
    { singleton: "global", jambasePeriod: { $ne: period } },
    { $set: { jambasePeriod: period, jambaseCount: 0 } },
  );
  const res = await GlobalModel.updateOne(
    {
      singleton: "global",
      jambasePeriod: period,
      jambaseCount: { $lt: JAMBASE_MONTHLY_LIMIT },
    },
    { $inc: { jambaseCount: 1 } },
  );
  return res.matchedCount === 1;
}

export async function refundJambaseQuota(): Promise<void> {
  await GlobalModel.updateOne(
    { singleton: "global", jambaseCount: { $gt: 0 } },
    { $inc: { jambaseCount: -1 } },
  );
}

export function normalizeJambaseEvent(
  event: JambaseEvent,
  artist: WatchedArtist,
): TlEvent | null {
  if (!event.startDate || !/^\d{4}-\d{2}-\d{2}/.test(event.startDate))
    return null;
  const dateOnly: string = event.startDate.slice(0, 10);
  const timeFromDate: string | null =
    event.startDate.length > 10 ? event.startDate.slice(11, 19) : null;
  const rawTime: string = event.startTime || timeFromDate || "20:00:00";
  const timeOnly = rawTime.length === 5 ? `${rawTime}:00` : rawTime.slice(0, 8);
  const loc = event.location || {};
  const geo = loc.geo || {};
  const addr = loc.address || {};
  const ticketOffer = (event.offers || []).find(
    (o: any) => o.category === "Tickets" || o.name === "Tickets",
  );
  const performer = (event.performer || []).find((p: any) => p.name) || {};
  return {
    id: `jb_${event.identifier}`,
    provider: "jambase",
    artistName: artist.name,
    artistId: artist.id,
    eventName: event.name || artist.name,
    performers: (event.performer || []).map((p: any) => p.name).filter(Boolean),
    venueName: loc.name || "Unknown Venue",
    venueCity: addr.addressLocality || "Unknown City",
    venueLat: parseCoord(geo.latitude),
    venueLon: parseCoord(geo.longitude),
    datetime: `${dateOnly}T${timeOnly}`,
    ticketUrl: ticketOffer?.url || null,
    eventUrl: event.url || null,
    thumbUrl: pickThumbUrl(performer.image) || pickThumbUrl(event.image || []),
  };
}

export async function fetchJambaseEvents(
  artists: WatchedArtist[],
): Promise<TlEvent[]> {
  const apiKey = getTuneloreEnv().JAMBASE_API_KEY;
  if (!apiKey) return [];

  const allEvents: TlEvent[] = [];
  for (const artist of artists) {
    try {
      let page = 1;
      let totalPages = 1;
      while (page <= totalPages && page <= 5) {
        if (!(await takeJambaseQuota())) {
          logger.warn(
            "[tunelore] JamBase monthly quota (990) reached, stopping JamBase only",
          );
          return allEvents;
        }

        const url = new URL(JAMBASE_API);
        url.searchParams.set("artistId", `spotify:${artist.id}`);
        url.searchParams.set("perPage", "50");
        url.searchParams.set("page", String(page));

        const res = await fetch(url.toString(), {
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        });

        if (res.status === 401) {
          await refundJambaseQuota();
          logger.error(
            "[tunelore] JamBase 401: API key invalid or expired. Check JAMBASE_API_KEY.",
          );
          return allEvents;
        }

        if (res.status === 429) {
          logger.warn("[tunelore] JamBase rate limited, stopping");
          return allEvents;
        }

        if (!res.ok) throw new Error(`JamBase request failed: ${res.status}`);

        const data: any = await res.json();
        totalPages = data.pagination?.totalPages || 1;
        for (const event of data.events || []) {
          const normalized = normalizeJambaseEvent(event, artist);
          if (normalized) allEvents.push(normalized);
        }
        page++;
      }
    } catch (err) {
      logger.error(
        `[tunelore] JamBase fetch failed for ${artist.name}: ${(err as Error).message}`,
      );
    }
  }
  return allEvents;
}
