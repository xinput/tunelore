import type { IntervalHours } from "@tunelore/shared";

import type { SpotifyImage } from "../services/types";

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
  /** The user tracks this concert ("I'm going"). */
  going?: boolean;
  /** Last day ("YYYY-MM-DD") of a tracked concert that lasts several days. */
  endDate?: string | null;
};

export type { IntervalHours };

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
  concerts?: {
    setlistfmUsername: string | null;
    setlistfmAuto: boolean;
    setlistfmLastImportAt: string | null;
  };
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
  concerts?: { setlistfmUsername?: string | null; setlistfmAuto?: boolean };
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
  /** Who created it; the Spotify playlist lives in their account. */
  owner: { id: string; username: string };
  /** The viewer created it. Members see it and can update it, not forget it. */
  mine: boolean;
  users: { id: string; username: string }[];
  interval: AffinityIntervalBody;
  mode: "average" | "minima";
  nb: number;
  lastBuiltAt: string | null;
  lastTrackCount: number;
  /** Spotify invite link the creator pasted; expires 7 days after `setAt`. */
  invite: { url: string; setAt: string; expired: boolean } | null;
}

export interface AffinitySaveBody {
  userIds: string[];
  interval: AffinityIntervalBody;
  mode: "average" | "minima";
  nb?: number;
}

export interface WrappedGenres {
  distinct: number;
  top: { name: string; share: number }[];
}

export type SongFact =
  | { kind: "streak"; days: number }
  | { kind: "oneDay"; plays: number; date: string }
  | { kind: "firstMonth"; month: number }
  | { kind: "total"; plays: number };

export type VibeId =
  | "basementShow"
  | "arenaSoundcheck"
  | "nightDrive"
  | "festivalMainStage"
  | "arcadeAfterClosing"
  | "campfire"
  | "studyDesk"
  | "vinylCafe"
  | "rooftopGoldenHour"
  | "garageRehearsal";

export interface WrappedAlbum {
  id: string;
  name: string;
  artistName: string;
  imageUrl: string | null;
  plays: number;
  ms: number;
  days: number;
  /** Only the #1 album has one. */
  fact: { kind: "days"; days: number } | { kind: "minutes"; ms: number } | null;
}

export interface WrappedArtistCard {
  id: string;
  /** ISO string. */
  firstPlayedAt: string;
  /** "YYYY-MM-DD" in the user's timezone. */
  firstPlayedLocal: string;
  days: number;
  songs: number;
  ms: number;
  share: number;
  topSong: { name: string; imageUrl: string | null } | null;
}

export type TimeMachineFact =
  | { kind: "found"; artistName: string; playsSince: number }
  | { kind: "peakYear"; artistName: string; ms: number }
  | { kind: "loop"; songName: string; artistName: string; ms: number }
  | { kind: "album"; albumName: string; artistName: string; plays: number }
  | { kind: "stillPlaying"; songName: string; playsNow: number }
  | { kind: "faded"; artistName: string; msNow: number }
  | { kind: "minutes" };

/** One earlier year of the time machine (`/tunelore/wrapped/:year/time-machine`). */
export interface TimeMachineYear {
  year: number;
  topArtist: { name: string; imageUrl: string | null };
  topSong: { name: string; artistName: string; imageUrl: string | null } | null;
  ms: number;
  fact: TimeMachineFact;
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
    ms: number;
  }[];
  /** The earliest play of the year. */
  firstSong: {
    id: string;
    name: string;
    artistName: string;
    imageUrl: string | null;
    playedAt: string;
    /** Wall time in the user's timezone, "YYYY-MM-DD HH:mm". */
    local: string;
  } | null;
  /** Null without a usable release year. */
  musicalAge: { age: number; previousAge: number | null } | null;
  genres: WrappedGenres | null;
  /** Facts about the first three top songs. */
  songFacts: { id: string; fact: SongFact }[];
  distinctSongs: number;
  distinctAlbums: number;
  topAlbums: WrappedAlbum[];
  /** One card per top artist with plays. */
  artistCards: WrappedArtistCard[];
  vibe: VibeId | null;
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
  /** The concerts the user went to in the year; null without any. */
  concerts: {
    shows: number;
    acts: number;
    songsHeard: number;
    /** Null when no act was seen twice. */
    mostSeen: { name: string; shows: number } | null;
    /** The show after which the user played its act most more than before. */
    afterglow: {
      id: string;
      name: string;
      imageUrl: string | null;
      /** YYYY-MM-DD */
      date: string;
      /** Plays in the 30 days before the show day. */
      before: number;
      /** Plays in the 30 days after it. */
      after: number;
    } | null;
  } | null;
}

/** The stored "Tunelore Top <year>" playlist. */
export interface WrappedPlaylistDto {
  year: number;
  playlistId: string | null;
  lastBuiltAt: string | null;
  lastTrackCount: number;
}

// Concert tracking

/** "Did you go?" turns a past planned concert into "completed" or deletes it. */
export type ConcertStatus = "planning" | "completed";

export interface SetlistSongDto {
  name: string;
  cover: string | null;
  with: string | null;
  tape: boolean;
  info: string;
}

export interface ParsedSetlistDto {
  setlist_id: string;
  url: string;
  tour: string;
  date: string;
  venue_id: string;
  venue_name: string;
  last_updated: string;
  sets: { name: string; encore: number; songs: SetlistSongDto[] }[];
  /** The closest setlist of another show (concertarchives). */
  probable?: boolean;
}

export interface ConcertEventDto {
  key: string;
  source: "eventim" | "setlistfm" | "manual";
  sourceId: string;
  title: string;
  /** Set while the user named the event as a festival. */
  originalTitle?: string | null;
  /** Who added a shared manual event; only they may edit it. Unset on older events. */
  createdBy?: string | null;
  date: string;
  endDate: string | null;
  time: string | null;
  isFestival: boolean;
  hiddenVenues: string[];
  venueName: string;
  city: string;
  country: string;
  lat: number | null;
  lon: number | null;
  artists: { name: string; mbid: string; headliner: boolean }[];
  tourName: string;
  ticketUrl: string;
  info: string;
  eventimListed: boolean;
  setlists: Record<string, ParsedSetlistDto>;
  /** concertarchives page a manual concert was filled from, or "". */
  sourceUrl?: string;
}

export interface ConcertEntryDto {
  _id: string;
  eventKey: string;
  status: ConcertStatus;
  score: number | null;
  notes: string;
  startDate: string | null;
  endDate: string | null;
}

export interface ConcertListItemDto {
  entry: ConcertEntryDto;
  event: ConcertEventDto;
  posterUrl: string | null;
}

/** The user's listening history with the act on the bill they played most. */
export interface FanStatsDto {
  artist: string;
  plays: number;
  /** Concerts of the act the user already went to. */
  seenLive: number;
  firstPlay: { date: string; track: string };
  topTrack: { name: string; plays: number };
}

/** What the act the user played most has been playing lately (setlist.fm). */
export interface ForecastDto {
  artist: string;
  shows: number;
  headline: { name: string; played: number };
  top: { name: string; played: number }[];
  setLength: number;
  known: number;
}

/** An act on the bill, linked to its artist page when it is in the library. */
export interface LineupActDto {
  name: string;
  artistId: string | null;
  images: SpotifyImage[];
}

export interface ConcertDetailDto {
  event: ConcertEventDto;
  entries: ConcertEntryDto[];
  posterUrl: string | null;
  /** Missing from servers older than the client. */
  lineup?: LineupActDto[];
}

export type ConcertSnapshotDto = Omit<ConcertEventDto, "eventimListed"> & {
  posterUrl: string | null;
};

export interface ConcertSearchSection {
  hits: { snapshot: ConcertSnapshotDto; tracked: boolean }[];
  total: number;
  page: number;
  hidden: number;
  error: string | null;
}

export interface ConcertSearchDto {
  upcoming: ConcertSearchSection;
  past: ConcertSearchSection;
  pastEnabled: boolean;
  area: { lat: number; lon: number; radiusKm: number } | null;
}

export interface PosterCandidateDto {
  imageUrl: string;
  thumbnail: string;
  title: string;
  pageUrl: string;
}

export interface ConcertStatsDto {
  count: number;
  perYear: { year: number; count: number }[];
  /** artistId / trackId: the Spotify ids when the name is in the library. */
  topArtists: { name: string; count: number; artistId: string | null }[];
  topVenues: { name: string; count: number }[];
  topCities: { name: string; count: number }[];
  topSongs: {
    song: string;
    artist: string;
    count: number;
    artistId: string | null;
    trackId: string | null;
  }[];
  songsHeard: number;
}

/** A concert the user went to, as "Seen live" lists it. */
export interface LiveConcertDto {
  key: string;
  title: string;
  date: string;
  venueName: string;
  city: string;
  posterUrl: string | null;
  score: number | null;
  /** Songs only: "Opener", "Encore", "Song 4 of 17". */
  slot?: string;
}

export interface LiveDto {
  count: number;
  /** Artists only. */
  songsHeard?: number;
  concerts: LiveConcertDto[];
}

/** Song page: lyrics (GET /tunelore/track/:id/lyrics). */
export interface SongLyricsDto {
  lyrics: { plain: string; synced: boolean; instrumental: boolean } | null;
  /** The lookup failed, so missing lyrics do not mean the song has none. */
  failed: boolean;
}

/** Song page: credits and background (GET /tunelore/track/:id/info). */
export interface SongInfoDto {
  credits: { role: string; people: { name: string; detail?: string }[] }[];
  about: { text: string; source: "wikipedia" | "lastfm"; url: string } | null;
  musicbrainzUrl: string | null;
}

/** Settings → Admin → Health (GET /tunelore/admin/health). */
export interface HealthEntryDto {
  key: string;
  label: string;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  failuresInARow: number;
  alerted: boolean;
  lastPausedAt: string | null;
  /** Stopped by the current Spotify block. */
  paused: boolean;
}

export interface HealthReportDto {
  spotify: {
    blockedUntil: string | null;
    /** The 429 that started the current or last block. */
    blockCause: {
      at: string;
      path: string;
      source: string;
      sourceLabel: string;
      retryAfterMs: number;
    } | null;
    sentLastHour: number;
    sentLastDay: number;
    bySource: {
      source: string;
      label: string;
      lastHour: number;
      lastDay: number;
    }[];
    topPaths: { path: string; count: number }[];
  };
  /** null when the server could not load it. */
  import: ImportStatusDto | null;
  jobs: HealthEntryDto[];
  users: HealthEntryDto[];
}

/** Track info for imported plays, as the server's importStatus reports it. */
export interface ImportStatusDto {
  waitingPlays: number;
  waitingTracks: number;
  perDay: number;
  perHour: number;
  /** null: the budget is too small to split, runs keep to the hourly share. */
  perRun: number | null;
  runEveryMinutes: number;
  usedLastHour: number;
  usedLastDay: number;
  tracksLastDay: number;
  requestsPerTrack: number;
  /** Songs the budget looks up per hour; 0 when it is too small for any. */
  tracksPerHour: number;
  etaMs: number | null;
}
