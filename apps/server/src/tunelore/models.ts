import { INTERVAL_HOURS, type IntervalHours } from "@tunelore/shared";
import { model, Schema, Types, type Document } from "mongoose";

import type { CollaborativeMode } from "../database/queries/collaborative";
import type { AffinityInterval } from "./affinity/interval";
import type {
  ConcertEntry,
  ConcertEvent,
  ConcertPoster,
} from "./concerts/types";
import type { WrappedYear } from "./wrapped/types";

export type ReleaseType = "album" | "single" | "ep";
export type EventProvider = "eventim" | "ticketmaster" | "jambase";
export type AlertKind = "release" | "event";

export interface Release {
  id: string;
  /** First credited artist. */
  artistId: string;
  /** Every credited artist; missing on releases stored before 2026-11-04. */
  artistIds?: string[];
  /** Credited artists' names, comma-joined. */
  artistName: string;
  /**
   * Artists credited only on the tracks of a single or EP (a guest on a
   * single Spotify lists under the main artist alone). Missing until looked up.
   */
  trackArtists?: { id: string; name: string }[];
  title: string;
  type: ReleaseType;
  releaseDate: string;
  spotifyUrl: string;
  spotifyUri: string;
  coverUrl: string | null;
  firstSeenAt: Date;
}

export interface TlEvent {
  id: string;
  provider: EventProvider;
  artistName: string;
  artistId: string | null;
  eventName: string;
  performers: string[];
  venueName: string | null;
  venueCity: string | null;
  venueLat: number | null;
  venueLon: number | null;
  datetime: string;
  ticketUrl: string | null;
  eventUrl: string | null;
  thumbUrl: string | null;
}

export interface TlGlobal {
  singleton: "global";
  vapidPublicKey: string;
  vapidPrivateKey: string;
  jambasePeriod: string | null;
  jambaseCount: number;
  releasesCheckedAt: Date | null;
  /** Spotify rate-limit block, kept across restarts. */
  spotifyBlockedUntil: Date | null;
  spotifyBlockCause: {
    at: Date;
    path: string;
    source: string;
    retryAfterMs: number;
  } | null;
}

export interface TlSettings {
  userId: Types.ObjectId;
  ntfy: { url: string | null; topic: string | null };
  notify: { releases: boolean; events: boolean };
  events: {
    lat: number | null;
    lon: number | null;
    radiusKm: number;
    intervalHours: IntervalHours;
    fallbackProviders: boolean;
    lastSyncAt: Date | null;
  };
  scope: { playThreshold: number; windowDays: number };
  releases: {
    intervalHours: IntervalHours;
    lastSyncAt: Date | null;
    /** The last sync that missed some artists; null after a complete one. */
    lastAttemptAt?: Date | null;
  };
  baselineAt: { releases: Date | null; events: Date | null };
  weekly: {
    enabled: boolean;
    total: number;
    releasesCap: number;
    topCap: number;
    /** 0 = Sunday … 6 = Saturday, server local time. */
    day: number;
    hour: number;
    playlistId: string | null;
    lastBuiltAt: Date | null;
    /** Start of the latest build, successful or not; spaces out retries. */
    lastAttemptAt: Date | null;
    /** Artists recommended by the last successful build, in playlist order. */
    lastRecommended: { artistId: string; artistName: string }[];
    /** Version of the Tunelore cover on the playlist; null = not uploaded. */
    coverVersion: number | null;
  };
  concerts: {
    setlistfmUsername: string | null;
    /** Import the setlist.fm attended list every night. */
    setlistfmAuto: boolean;
    setlistfmLastImportAt: Date | null;
  };
}

/** Health of a scheduled job or of one user's play polling (Settings → Admin). */
export interface HealthEntry {
  key: string;
  kind: "job" | "user";
  label: string;
  lastRunAt: Date | null;
  lastSuccessAt: Date | null;
  lastError: string | null;
  lastErrorAt: Date | null;
  failuresInARow: number;
  /** An alert went out for the current failure streak. */
  alerted: boolean;
  /** Last run that Spotify's rate limit stopped (not a failure). */
  lastPausedAt: Date | null;
}

export interface Watchlist {
  userId: Types.ObjectId;
  followedIds: string[];
  playedIds: string[];
  names: Record<string, string>;
  followScopeMissing: boolean;
  updatedAt: Date;
}

export interface Alert {
  userId: Types.ObjectId;
  kind: AlertKind;
  itemId: string;
  status: "notified" | "baseline";
  at: Date;
}

export interface PushSubscription {
  userId: Types.ObjectId;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: Date;
}

/** One device's recorded intent about push, from the banner or the toggle. */
export interface PushPrompt {
  userId: Types.ObjectId;
  /** Client-generated id from localStorage; not an endpoint. */
  deviceId: string;
  decision: "enabled" | "declined";
  at: Date;
}

/** An event the user marked as "not this artist"; hidden from their feed and alerts. */
export interface HiddenEvent {
  userId: Types.ObjectId;
  eventId: string;
  artistName: string;
  eventName: string;
  datetime: string;
  at: Date;
}

/** An artist the user excluded from release and concert tracking; stats stay. */
export interface UntrackedArtist {
  userId: Types.ObjectId;
  artistId: string;
  artistName: string;
  at: Date;
}

/** A stored Affinity playlist: one per owner and set of users. */
/** A computed Wrapped year (see wrapped/cache.ts for when it is reused). */
export interface WrappedCache {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  year: number;
  version: number;
  /** Plays of that year when computed. */
  playCount: number;
  /** All plays up to the end of that year; first listens depend on them. */
  playCountUntil?: number;
  data: WrappedYear;
  computedAt: Date;
  /** Timezone the year was computed in; another timezone makes it stale. */
  timezone?: string;
}

/** The "Tunelore Top <year>" playlist of a user. */
export interface WrappedPlaylist {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  year: number;
  playlistId: string | null;
  coverVersion: number | null;
  lastBuiltAt: Date | null;
  lastTrackCount: number;
}

export interface AffinityPlaylist {
  _id: Types.ObjectId;
  ownerId: Types.ObjectId;
  /** All users incl. the owner, sorted by id. */
  userIds: Types.ObjectId[];
  /** `userIds` joined with ",": unique per owner. */
  key: string;
  playlistId: string | null;
  name: string;
  interval: AffinityInterval;
  mode: CollaborativeMode;
  nb: number;
  coverVersion: number | null;
  lastBuiltAt: Date | null;
  lastTrackCount: number;
  /** Spotify "Invite collaborators" link the creator pasted; null when none. */
  inviteUrl: string | null;
  /** When the link was pasted: Spotify invite links expire after 7 days. */
  inviteSetAt: Date | null;
  createdAt: Date;
}

const releaseSchema = new Schema<Release>({
  id: { type: String, required: true, unique: true },
  artistId: { type: String, required: true, index: true },
  artistIds: { type: [String], default: undefined, index: true },
  artistName: { type: String, required: true },
  trackArtists: {
    type: [{ _id: false, id: String, name: String }],
    default: undefined,
  },
  title: { type: String, required: true },
  type: { type: String, enum: ["album", "single", "ep"], required: true },
  releaseDate: { type: String, required: true },
  spotifyUrl: { type: String, required: true },
  spotifyUri: { type: String, required: true },
  coverUrl: { type: String, default: null },
  firstSeenAt: { type: Date, default: () => new Date() },
});

/** Releases crediting any of these artists (older releases: only artistId). */
export function releasesBy(ids: string[]) {
  return { $or: [{ artistIds: { $in: ids } }, { artistId: { $in: ids } }] };
}

export function releaseArtistIds(
  r: Pick<Release, "artistId" | "artistIds">,
): string[] {
  return r.artistIds?.length ? r.artistIds : [r.artistId];
}

const eventSchema = new Schema<TlEvent>({
  id: { type: String, required: true, unique: true },
  provider: {
    type: String,
    enum: ["eventim", "ticketmaster", "jambase"],
    required: true,
  },
  artistName: { type: String, required: true },
  artistId: { type: String, default: null, index: true },
  eventName: { type: String, required: true },
  performers: { type: [String], default: [] },
  venueName: { type: String, default: null },
  venueCity: { type: String, default: null },
  venueLat: { type: Number, default: null },
  venueLon: { type: Number, default: null },
  datetime: { type: String, required: true },
  ticketUrl: { type: String, default: null },
  eventUrl: { type: String, default: null },
  thumbUrl: { type: String, default: null },
});

const globalSchema = new Schema<TlGlobal>({
  // Unique key so concurrent upserts in getGlobal cannot create two documents.
  singleton: {
    type: String,
    enum: ["global"],
    default: "global",
    unique: true,
  },
  vapidPublicKey: { type: String, default: "" },
  vapidPrivateKey: { type: String, default: "" },
  spotifyBlockedUntil: { type: Date, default: null },
  spotifyBlockCause: { type: Schema.Types.Mixed, default: null },
  jambasePeriod: { type: String, default: null },
  jambaseCount: { type: Number, default: 0 },
  releasesCheckedAt: { type: Date, default: null },
});

const settingsSchema = new Schema<TlSettings>(
  {
    userId: { type: Schema.Types.ObjectId, required: true, unique: true },
    ntfy: {
      url: { type: String, default: null },
      topic: { type: String, default: null },
    },
    notify: {
      releases: { type: Boolean, default: true },
      events: { type: Boolean, default: true },
    },
    events: {
      lat: { type: Number, default: null },
      lon: { type: Number, default: null },
      radiusKm: { type: Number, default: 65 },
      intervalHours: { type: Number, enum: [...INTERVAL_HOURS], default: 24 },
      fallbackProviders: { type: Boolean, default: false },
      lastSyncAt: { type: Date, default: null },
    },
    scope: {
      playThreshold: { type: Number, default: 20 },
      windowDays: { type: Number, default: 180 },
    },
    releases: {
      intervalHours: { type: Number, enum: [...INTERVAL_HOURS], default: 24 },
      lastSyncAt: { type: Date, default: null },
      lastAttemptAt: { type: Date, default: null },
    },
    baselineAt: {
      releases: { type: Date, default: null },
      events: { type: Date, default: null },
    },
    weekly: {
      enabled: { type: Boolean, default: false },
      total: { type: Number, default: 50 },
      releasesCap: { type: Number, default: 20 },
      topCap: { type: Number, default: 20 },
      day: { type: Number, default: 5 },
      hour: { type: Number, default: 6 },
      playlistId: { type: String, default: null },
      lastBuiltAt: { type: Date, default: null },
      lastAttemptAt: { type: Date, default: null },
      lastRecommended: {
        type: [{ artistId: String, artistName: String, _id: false }],
        default: [],
      },
      coverVersion: { type: Number, default: null },
    },
    concerts: {
      setlistfmUsername: { type: String, default: null },
      setlistfmAuto: { type: Boolean, default: false },
      setlistfmLastImportAt: { type: Date, default: null },
    },
  },
  { minimize: false },
);

const watchlistSchema = new Schema<Watchlist>(
  {
    userId: { type: Schema.Types.ObjectId, required: true, unique: true },
    followedIds: { type: [String], default: [] },
    playedIds: { type: [String], default: [] },
    names: { type: Schema.Types.Mixed, default: {} },
    followScopeMissing: { type: Boolean, default: false },
    updatedAt: { type: Date, default: () => new Date() },
  },
  { minimize: false },
);

const alertSchema = new Schema<Alert>({
  userId: { type: Schema.Types.ObjectId, required: true },
  kind: { type: String, enum: ["release", "event"], required: true },
  itemId: { type: String, required: true },
  status: { type: String, enum: ["notified", "baseline"], required: true },
  at: { type: Date, default: () => new Date() },
});
alertSchema.index({ userId: 1, kind: 1, itemId: 1 }, { unique: true });

const pushSubscriptionSchema = new Schema<PushSubscription>({
  userId: { type: Schema.Types.ObjectId, required: true, index: true },
  endpoint: { type: String, required: true, unique: true },
  keys: {
    p256dh: { type: String, required: true },
    auth: { type: String, required: true },
  },
  createdAt: { type: Date, default: () => new Date() },
});

const pushPromptSchema = new Schema<PushPrompt>({
  userId: { type: Schema.Types.ObjectId, required: true, index: true },
  deviceId: { type: String, required: true },
  decision: { type: String, enum: ["enabled", "declined"], required: true },
  at: { type: Date, default: () => new Date() },
});
pushPromptSchema.index({ userId: 1, deviceId: 1 }, { unique: true });

const hiddenEventSchema = new Schema<HiddenEvent>({
  userId: { type: Schema.Types.ObjectId, required: true },
  eventId: { type: String, required: true },
  artistName: { type: String, required: true },
  eventName: { type: String, default: "" },
  datetime: { type: String, required: true },
  at: { type: Date, default: () => new Date() },
});
hiddenEventSchema.index({ userId: 1, eventId: 1 }, { unique: true });

const untrackedArtistSchema = new Schema<UntrackedArtist>({
  userId: { type: Schema.Types.ObjectId, required: true },
  artistId: { type: String, required: true },
  artistName: { type: String, required: true },
  at: { type: Date, default: () => new Date() },
});
untrackedArtistSchema.index({ userId: 1, artistId: 1 }, { unique: true });

const affinityPlaylistSchema = new Schema<AffinityPlaylist>({
  ownerId: { type: Schema.Types.ObjectId, required: true },
  userIds: { type: [Schema.Types.ObjectId], required: true },
  key: { type: String, required: true },
  playlistId: { type: String, default: null },
  name: { type: String, default: "" },
  interval: { type: Schema.Types.Mixed, required: true },
  mode: { type: String, required: true },
  nb: { type: Number, required: true },
  coverVersion: { type: Number, default: null },
  lastBuiltAt: { type: Date, default: null },
  lastTrackCount: { type: Number, default: 0 },
  inviteUrl: { type: String, default: null },
  inviteSetAt: { type: Date, default: null },
  createdAt: { type: Date, default: () => new Date() },
});
affinityPlaylistSchema.index({ ownerId: 1, key: 1 }, { unique: true });
affinityPlaylistSchema.index({ userIds: 1 });
affinityPlaylistSchema.index({ key: 1 });

const wrappedCacheSchema = new Schema<WrappedCache>({
  userId: { type: Schema.Types.ObjectId, required: true },
  year: { type: Number, required: true },
  version: { type: Number, required: true },
  playCount: { type: Number, required: true },
  playCountUntil: { type: Number },
  data: { type: Schema.Types.Mixed, required: true },
  computedAt: { type: Date, required: true },
  timezone: { type: String },
});
wrappedCacheSchema.index({ userId: 1, year: 1 }, { unique: true });

const wrappedPlaylistSchema = new Schema<WrappedPlaylist>({
  userId: { type: Schema.Types.ObjectId, required: true },
  year: { type: Number, required: true },
  playlistId: { type: String, default: null },
  coverVersion: { type: Number, default: null },
  lastBuiltAt: { type: Date, default: null },
  lastTrackCount: { type: Number, default: 0 },
});
wrappedPlaylistSchema.index({ userId: 1, year: 1 }, { unique: true });

const healthSchema = new Schema<HealthEntry>({
  key: { type: String, required: true },
  kind: { type: String, enum: ["job", "user"], required: true },
  label: { type: String, required: true },
  lastRunAt: { type: Date, default: null },
  lastSuccessAt: { type: Date, default: null },
  lastError: { type: String, default: null },
  lastErrorAt: { type: Date, default: null },
  failuresInARow: { type: Number, default: 0 },
  alerted: { type: Boolean, default: false },
  lastPausedAt: { type: Date, default: null },
});
healthSchema.index({ key: 1 }, { unique: true });

export const ReleaseModel = model("TlRelease", releaseSchema, "tl_releases");
export const EventModel = model("TlEvent", eventSchema, "tl_events");
export const GlobalModel = model("TlGlobal", globalSchema, "tl_global");
export const SettingsModel = model("TlSettings", settingsSchema, "tl_settings");
export const WatchlistModel = model(
  "TlWatchlist",
  watchlistSchema,
  "tl_watchlists",
);
export const AlertModel = model("TlAlert", alertSchema, "tl_alerts");
export const PushSubscriptionModel = model(
  "TlPushSubscription",
  pushSubscriptionSchema,
  "tl_push_subscriptions",
);

export const PushPromptModel = model(
  "TlPushPrompt",
  pushPromptSchema,
  "tl_push_prompts",
);

export const HiddenEventModel = model(
  "TlHiddenEvent",
  hiddenEventSchema,
  "tl_hidden_events",
);

export const UntrackedArtistModel = model(
  "TlUntrackedArtist",
  untrackedArtistSchema,
  "tl_untracked_artists",
);

export const AffinityPlaylistModel = model(
  "TlAffinityPlaylist",
  affinityPlaylistSchema,
  "tl_affinity_playlists",
);

export const WrappedCacheModel = model(
  "TlWrappedCache",
  wrappedCacheSchema,
  "tl_wrapped",
);

export const WrappedPlaylistModel = model(
  "TlWrappedPlaylist",
  wrappedPlaylistSchema,
  "tl_wrapped_playlists",
);

const concertEventSchema = new Schema<ConcertEvent>(
  {
    key: { type: String, required: true, unique: true },
    source: {
      type: String,
      enum: ["eventim", "setlistfm", "manual"],
      required: true,
    },
    sourceId: { type: String, required: true },
    title: { type: String, required: true },
    originalTitle: { type: String, default: null },
    date: { type: String, required: true },
    endDate: { type: String, default: null },
    time: { type: String, default: null },
    isFestival: { type: Boolean, default: false },
    hiddenVenues: { type: [String], default: [] },
    venueName: { type: String, default: "" },
    city: { type: String, default: "" },
    country: { type: String, default: "" },
    lat: { type: Number, default: null },
    lon: { type: Number, default: null },
    setlistfmVenueId: { type: String, default: "" },
    artists: {
      type: [{ name: String, mbid: String, headliner: Boolean, _id: false }],
      default: [],
    },
    tourName: { type: String, default: "" },
    ticketUrl: { type: String, default: "" },
    info: { type: String, default: "" },
    eventimListed: { type: Boolean, default: true },
    posterId: { type: Schema.Types.ObjectId, default: null },
    posterSourceUrl: { type: String, default: "" },
    posterSearchedAt: { type: Date, default: null },
    setlists: { type: Schema.Types.Mixed, default: {} },
    setlistsCheckedAt: { type: Date, default: null },
    setlistsLastUpdated: { type: Date, default: null },
    sourceUrl: { type: String, default: "" },
    createdBy: { type: Schema.Types.ObjectId, default: null },
  },
  { minimize: false },
);

const concertSchema = new Schema<ConcertEntry>({
  userId: { type: Schema.Types.ObjectId, required: true },
  eventKey: { type: String, required: true, index: true },
  status: { type: String, enum: ["planning", "completed"], required: true },
  score: { type: Number, default: null, min: 0, max: 10 },
  notes: { type: String, default: "" },
  startDate: { type: Date, default: null },
  endDate: { type: Date, default: null },
  createdAt: { type: Date, default: () => new Date() },
});
concertSchema.index({ userId: 1, eventKey: 1, startDate: 1 }, { unique: true });
concertSchema.index({ userId: 1, status: 1 });

const concertPosterSchema = new Schema<ConcertPoster>({
  data: { type: Buffer, required: true },
  width: { type: Number, required: true },
  height: { type: Number, required: true },
  updatedAt: { type: Date, default: () => new Date() },
});

export const ConcertEventModel = model(
  "TlConcertEvent",
  concertEventSchema,
  "tl_concert_events",
);

export const ConcertModel = model("TlConcert", concertSchema, "tl_concerts");

export const ConcertPosterModel = model(
  "TlConcertPoster",
  concertPosterSchema,
  "tl_concert_posters",
);

/**
 * An imported play whose track Spotify has not been asked about yet. The import
 * stores these instead of looking the track up; enrichPendingPlays turns them
 * into plays later, within the Spotify request budget.
 */
export interface TlPendingPlay {
  owner: Types.ObjectId;
  trackId: string;
  playedAt: Date;
  trackName: string;
  artistName: string;
  /** From the export; becomes the play's exact msPlayed. */
  msPlayed?: number;
  /** Other versions of the track; a stored play of one is a duplicate. */
  sameAs?: string[];
  /** Failed lookups of the track; at MAX_TRACK_ATTEMPTS it is parked. */
  attempts?: number;
  /** The track is not looked up again before this (after a failed lookup). */
  retryAfter?: Date;
}

const pendingPlaySchema = new Schema<TlPendingPlay>({
  owner: { type: Schema.Types.ObjectId, required: true },
  trackId: { type: String, required: true, index: true },
  playedAt: { type: Date, required: true },
  trackName: { type: String, default: "" },
  artistName: { type: String, default: "" },
  msPlayed: { type: Number },
  sameAs: { type: [String], default: undefined },
  attempts: { type: Number },
  retryAfter: { type: Date },
});
pendingPlaySchema.index(
  { owner: 1, trackId: 1, playedAt: 1 },
  { unique: true },
);

export const PendingPlayModel = model(
  "TlPendingPlay",
  pendingPlaySchema,
  "tl_pending_plays",
);

export const HealthModel = model("TlHealth", healthSchema, "tl_health");

/**
 * Spotify requests of the history import, counted per bucket of time, so the
 * import's hourly and daily budget survives a restart (pendingPlays.ts).
 */
export interface TlImportRequests {
  /** Start of the bucket. */
  at: Date;
  count: number;
}

const importRequestsSchema = new Schema<TlImportRequests>({
  at: { type: Date, required: true, unique: true },
  count: { type: Number, required: true, default: 0 },
});

export const ImportRequestsModel = model(
  "TlImportRequests",
  importRequestsSchema,
  "tl_import_requests",
);

/** When a part of a song's info was looked up last. */
export interface SongInfoCheck {
  at: Date;
  /** Every source answered (found or not found); false after an error. */
  ok: boolean;
}

/**
 * Lyrics, credits and background of a song, cached per Spotify track id
 * (songInfo/). The fields are null or empty when the source had nothing.
 */
export interface TlSongInfo {
  trackId: string;
  lyrics: {
    plain: string;
    /** LRC text with [mm:ss.xx] stamps, kept for a future Now Playing view. */
    synced: string | null;
    instrumental: boolean;
  } | null;
  credits: { role: string; people: { name: string; detail?: string }[] }[];
  about: { text: string; source: "wikipedia" | "lastfm"; url: string } | null;
  /** The MusicBrainz recording the credits come from. */
  mbid: string | null;
  /** Lyrics and the rest are looked up apart; missing = never looked up. */
  lyricsCheck?: SongInfoCheck | null;
  detailsCheck?: SongInfoCheck | null;
}

const songInfoSchema = new Schema<TlSongInfo>({
  trackId: { type: String, required: true, unique: true },
  lyrics: { type: Schema.Types.Mixed, default: null },
  credits: { type: Schema.Types.Mixed, default: [] },
  about: { type: Schema.Types.Mixed, default: null },
  mbid: { type: String, default: null },
  lyricsCheck: { type: Schema.Types.Mixed, default: null },
  detailsCheck: { type: Schema.Types.Mixed, default: null },
});

export const SongInfoModel = model(
  "TlSongInfo",
  songInfoSchema,
  "tl_song_info",
);

export const tuneloreModels = [
  SongInfoModel,
  HealthModel,
  PendingPlayModel,
  ReleaseModel,
  EventModel,
  GlobalModel,
  SettingsModel,
  WatchlistModel,
  AlertModel,
  PushSubscriptionModel,
  PushPromptModel,
  HiddenEventModel,
  UntrackedArtistModel,
  AffinityPlaylistModel,
  WrappedCacheModel,
  WrappedPlaylistModel,
  ConcertEventModel,
  ConcertModel,
  ConcertPosterModel,
  ImportRequestsModel,
];

/** Get-or-create the single `tl_global` document (atomic, race-free). */
export async function getGlobal(): Promise<TlGlobal & Document> {
  return GlobalModel.findOneAndUpdate(
    { singleton: "global" },
    {
      $setOnInsert: {
        singleton: "global",
        vapidPublicKey: "",
        vapidPrivateKey: "",
        jambasePeriod: null,
        jambaseCount: 0,
        releasesCheckedAt: null,
      },
    },
    { upsert: true, returnDocument: "after" },
  ).orFail();
}
