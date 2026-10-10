export type ReleaseType = "album" | "single" | "ep";
export type EventProvider = "eventim" | "ticketmaster" | "jambase";

export interface Release {
  id: string;
  artistId: string;
  artistName: string;
  title: string;
  type: ReleaseType;
  releaseDate: string;
  spotifyUrl: string;
  spotifyUri: string;
  coverUrl: string | null;
  firstSeenAt: string;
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

export type DisplayEvent = TlEvent & {
  isFestival: boolean;
  festivalName: string | null;
  artists: { name: string; artistId: string | null; eventIds: string[] }[];
};

/** An event the user marked as "not this artist". */
export interface HiddenEvent {
  eventId: string;
  artistName: string;
  eventName: string;
  datetime: string;
  at: string;
}

/** An artist excluded from release and concert tracking; stats stay. */
export interface ArtistHit {
  id: string;
  name: string;
  image: string | null;
}

export interface UntrackedArtist {
  artistId: string;
  artistName: string;
  at: string;
  /** Tunelore has the artist (an artist page exists). */
  inLibrary?: boolean;
}

export type Reasons = { followed: boolean; plays: number };
export type ReleaseFeedItem = Release & { reasons: Reasons };
export type EventFeedItem = DisplayEvent & {
  plays: number;
  distanceKm: number;
};

export type IntervalHours = 6 | 12 | 24 | 48 | 72 | 168;

export interface TlSettings {
  ntfy: { url: string | null; topic: string | null };
  notify: { releases: boolean; events: boolean };
  events: {
    lat: number | null;
    lon: number | null;
    radiusKm: number;
    intervalHours: IntervalHours;
    fallbackProviders: boolean;
    lastSyncAt: string | null;
  };
  scope: { playThreshold: number; windowDays: number };
  releases: { intervalHours: IntervalHours; lastSyncAt: string | null };
  baselineAt: { releases: string | null; events: string | null };
  weekly: WeeklySettings;
}

export interface WeeklySettings {
  enabled: boolean;
  total: number;
  releasesCap: number;
  topCap: number;
  /** 0 = Sunday … 6 = Saturday, server time. */
  day: number;
  hour: number;
  playlistId: string | null;
  lastBuiltAt: string | null;
  lastAttemptAt: string | null;
  /** Artists recommended by the last successful build. */
  lastRecommended: { artistId: string; artistName: string }[];
}

export interface SettingsResponse {
  settings: TlSettings;
  followScopeMissing: boolean;
}

export type SettingsPatch = {
  ntfy?: { url?: string | null; topic?: string | null };
  notify?: { releases?: boolean; events?: boolean };
  events?: {
    lat?: number | null;
    lon?: number | null;
    radiusKm?: number;
    intervalHours?: IntervalHours;
    fallbackProviders?: boolean;
  };
  scope?: { playThreshold?: number; windowDays?: number };
  releases?: { intervalHours?: IntervalHours };
  weekly?: Partial<
    Pick<
      WeeklySettings,
      "enabled" | "total" | "releasesCap" | "topCap" | "day" | "hour"
    >
  >;
};

export interface ArtistRadar {
  releases: ReleaseFeedItem[];
  events: EventFeedItem[];
}

export type AffinityIntervalBody =
  | {
      type: "preset";
      name: "Today" | "This week" | "This month" | "This year" | "All";
    }
  | { type: "custom"; start: string; end: string };

/** A stored Affinity playlist (`/tunelore/affinity/playlists`). */
export interface AffinityPlaylist {
  id: string;
  playlistId: string | null;
  name: string;
  users: { id: string; username: string }[];
  interval: AffinityIntervalBody;
  mode: "average" | "minima";
  nb: number;
  lastBuiltAt: string | null;
  lastTrackCount: number;
}

export interface AffinitySaveBody {
  userIds: string[];
  interval: AffinityIntervalBody;
  mode: "average" | "minima";
  nb?: number;
}

/** A user's Wrapped year (`/tunelore/wrapped/:year`). Dates are ISO strings. */
export interface WrappedData {
  year: number;
  partial: boolean;
  start: string;
  end: string;
  firstYear: boolean;
  totalMs: number;
  totalPlays: number;
  monthMs: number[];
  previousYearMs: number | null;
  topArtists: {
    id: string;
    name: string;
    imageUrl: string | null;
    plays: number;
    ms: number;
  }[];
  topArtistPeakMonth: number;
  topSongs: {
    id: string;
    name: string;
    artistName: string;
    imageUrl: string | null;
    plays: number;
  }[];
  hourMs: number[];
  peakHour: number;
  lateShare: number;
  distinctArtists: number;
  newArtists: number | null;
  bestNewFind: {
    id: string;
    name: string;
    imageUrl: string | null;
    firstPlayedAt: string;
    plays: number;
  } | null;
  era: {
    decades: { label: string; share: number }[];
    averageYear: number;
    shareThisYear: number;
  } | null;
}

/** The stored "Tunelore Top <year>" playlist. */
export interface WrappedPlaylistDto {
  year: number;
  playlistId: string | null;
  lastBuiltAt: string | null;
  lastTrackCount: number;
}
