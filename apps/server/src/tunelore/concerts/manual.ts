/**
 * Concerts entered by hand, optionally filled from a concertarchives.org page
 * by the bookmarklet (the site blocks server requests with a Cloudflare
 * challenge, so the user's browser reads it).
 */
import { randomBytes } from "node:crypto";

import type { ParsedSetlist } from "./types";

/** setlist.fm's closest setlist of another show, as concertarchives shows it. */
export type ProbableInput = {
  act: string;
  /** YYYY-MM-DD of the other show */
  date: string;
  url: string;
  songs: string[];
};

export type ManualInput = {
  title: string;
  date: string;
  endDate?: string;
  venueName: string;
  city: string;
  isFestival: boolean;
  artists: { name: string; headliner: boolean }[];
  sourceUrl?: string;
  probableSetlists?: ProbableInput[];
};

export type ManualEdit = Omit<ManualInput, "sourceUrl" | "probableSetlists">;

const CA_CONCERT =
  /^https:\/\/www\.concertarchives\.org\/concerts\/([a-z0-9-]+)$/;

/** Shared key for a concertarchives concert, so users track one event. */
export function manualKey(sourceUrl: string | undefined): string {
  const slug = sourceUrl ? CA_CONCERT.exec(sourceUrl)?.[1] : undefined;
  return slug
    ? `manual:ca-${slug}`
    : `manual:${randomBytes(6).toString("hex")}`;
}

export function probableSetlist(p: ProbableInput): ParsedSetlist {
  const last = new URL(p.url).pathname
    .replace(/\.html$/, "")
    .split("-")
    .pop();
  return {
    setlist_id: last ?? "",
    url: p.url,
    tour: "",
    date: p.date,
    venue_id: "",
    venue_name: "",
    // Older than any real setlist, so the setlist sync replaces it
    last_updated: "",
    sets: [
      {
        name: "",
        encore: 0,
        songs: p.songs.map((name) => ({
          name,
          cover: null,
          with: null,
          tape: false,
          info: "",
        })),
      },
    ],
    probable: true,
  };
}
