import type { Types } from "mongoose";

export type ConcertSource = "eventim" | "setlistfm" | "manual";
/** "Did you go?" turns a past planned concert into "completed" or deletes it. */
export type ConcertStatus = "planning" | "completed";

export interface ConcertArtist {
  name: string;
  mbid: string;
  headliner: boolean;
}

export interface SetlistSong {
  name: string;
  cover: string | null;
  with: string | null;
  tape: boolean;
  info: string;
}

/**
 * One act's setlist. Same snake_case shape as Medialore's
 * `ConcertEvent.setlists` values, so imported data is stored unchanged.
 */
export interface ParsedSetlist {
  setlist_id: string;
  url: string;
  tour: string;
  /** YYYY-MM-DD */
  date: string;
  venue_id: string;
  venue_name: string;
  /** setlist.fm lastUpdated, e.g. "2026-01-30T10:00:00.000+0000" */
  last_updated: string;
  sets: { name: string; encore: number; songs: SetlistSong[] }[];
  /** The closest setlist of another show (concertarchives); absent = real. */
  probable?: boolean;
}

/** Keyed by act name; an act on a second festival day gets "Name · YYYY-MM-DD". */
export type Setlists = Record<string, ParsedSetlist>;

/** Shared event snapshot, one per event for all users (`tl_concert_events`). */
export interface ConcertEvent {
  /** `eventim:<productId>`, `setlistfm:<id>` or `manual:<id>`; never changes source. */
  key: string;
  source: ConcertSource;
  sourceId: string;
  title: string;
  /** The provider's title while the user named the event as a festival. */
  originalTitle: string | null;
  /** YYYY-MM-DD */
  date: string;
  endDate: string | null;
  /** HH:MM, null = unknown (20:00 local is assumed). */
  time: string | null;
  isFestival: boolean;
  hiddenVenues: string[];
  venueName: string;
  city: string;
  /** ISO-2 or "" */
  country: string;
  lat: number | null;
  lon: number | null;
  setlistfmVenueId: string;
  artists: ConcertArtist[];
  tourName: string;
  ticketUrl: string;
  info: string;
  eventimListed: boolean;
  posterId: Types.ObjectId | null;
  posterSourceUrl: string;
  posterSearchedAt: Date | null;
  setlists: Setlists;
  setlistsCheckedAt: Date | null;
  setlistsLastUpdated: Date | null;
  /** concertarchives page a manual event was filled from, or "". */
  sourceUrl: string;
  /**
   * User who added a manual event; only they edit it. null = provider event
   * or a manual event from before this field (any user tracking it edits).
   */
  createdBy?: Types.ObjectId | null;
}

/** A user's own concert entry (`tl_concerts`); repeats are separate rows. */
export interface ConcertEntry {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  eventKey: string;
  status: ConcertStatus;
  /** 0–10 */
  score: number | null;
  notes: string;
  startDate: Date | null;
  endDate: Date | null;
  createdAt: Date;
}

/** Poster bytes (`tl_concert_posters`). */
export interface ConcertPoster {
  _id: Types.ObjectId;
  /** WebP */
  data: Buffer;
  width: number;
  height: number;
  updatedAt: Date;
}
