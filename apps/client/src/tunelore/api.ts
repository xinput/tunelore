import Axios from "axios";

import { api } from "../services/apis/api";
import type {
  ManualConcertDraft,
  ManualConcertEdit,
} from "./concerts/concertArchives";
import { markLeavingPage } from "./session";
import type {
  AffinityPlaylist,
  ConcertDetailDto,
  ConcertEntryDto,
  ConcertEventDto,
  ConcertListItemDto,
  ConcertSearchDto,
  ConcertStatsDto,
  FanStatsDto,
  ForecastDto,
  LiveDto,
  PosterCandidateDto,
  AffinitySaveBody,
  ArtistRadar,
  EventFeedItem,
  HealthReportDto,
  HiddenEvent,
  ReleaseFeedItem,
  SettingsPatch,
  SongInfoDto,
  SongLyricsDto,
  SettingsResponse,
  UntrackedArtist,
  ArtistHit,
  TimeMachineYear,
  WrappedData,
  WrappedPlaylistDto,
} from "./types";

const axios = Axios.create({
  baseURL: (window as any as { API_ENDPOINT: string }).API_ENDPOINT,
  withCredentials: true,
});

axios.interceptors.response.use(
  (response) => response,
  (error) => {
    // Guests on share links get 401 on the artist radar and must stay on the page.
    const isRadar = /\/radar$/.test(error.config?.url ?? "");
    const isGuestOnTunelore =
      api.publicToken && (error.config?.url ?? "").includes("/tunelore/");
    if (
      error.response &&
      error.response.status === 401 &&
      !isRadar &&
      !isGuestOnTunelore
    ) {
      markLeavingPage();
      window.location.pathname = "/login";
    }
    return Promise.reject(error);
  },
);

export const tuneloreApi = {
  releases: (): Promise<{ data: ReleaseFeedItem[] }> =>
    axios.get("/tunelore/releases"),
  events: (): Promise<{ data: EventFeedItem[] }> =>
    axios.get("/tunelore/events"),
  songInfo: (trackId: string): Promise<{ data: SongInfoDto }> =>
    axios.get(`/tunelore/track/${encodeURIComponent(trackId)}/info`),
  songLyrics: (trackId: string): Promise<{ data: SongLyricsDto }> =>
    axios.get(`/tunelore/track/${encodeURIComponent(trackId)}/lyrics`),
  artistRadar: (id: string): Promise<{ data: ArtistRadar }> =>
    axios.get(`/tunelore/artist/${encodeURIComponent(id)}/radar`),
  settings: (): Promise<{ data: SettingsResponse }> =>
    axios.get("/tunelore/settings"),
  updateSettings: (patch: SettingsPatch): Promise<{ data: SettingsResponse }> =>
    axios.put("/tunelore/settings", patch),
  pushKey: (): Promise<{ data: { publicKey: string } }> =>
    axios.get("/tunelore/push/key"),
  subscribe: (sub: PushSubscriptionJSON): Promise<{ data: void }> =>
    axios.post("/tunelore/push/subscribe", sub),
  unsubscribe: (endpoint: string): Promise<{ data: void }> =>
    axios.delete("/tunelore/push/subscribe", { data: { endpoint } }),
  pushPrompt: (
    deviceId: string,
  ): Promise<{ data: { decision: "enabled" | "declined" | null } }> =>
    axios.get("/tunelore/push/prompt", { params: { deviceId } }),
  setPushPrompt: (
    deviceId: string,
    decision: "enabled" | "declined",
  ): Promise<{ data: void }> =>
    axios.post("/tunelore/push/prompt", { deviceId, decision }),
  testNotification: (): Promise<{ data: { push: number; ntfy: boolean } }> =>
    axios.post("/tunelore/notify/test"),
  playAlbum: (uri: string): Promise<{ data: void }> =>
    axios.post("/tunelore/play", { uri }),
  sync: (): Promise<{ data: void }> => axios.post("/tunelore/sync"),
  pendingImportPlays: (): Promise<{ data: { plays: number } }> =>
    axios.get("/tunelore/import/pending"),
  adminHealth: (): Promise<{ data: HealthReportDto }> =>
    axios.get("/tunelore/admin/health"),
  buildWeekly: (): Promise<{ data: void }> =>
    axios.post("/tunelore/weekly/build"),
  hideEvents: (eventIds: string[]): Promise<{ data: { hidden: number } }> =>
    axios.post("/tunelore/events/hide", { eventIds }),
  unhideEvents: (eventIds: string[]): Promise<{ data: { restored: number } }> =>
    axios.post("/tunelore/events/unhide", { eventIds }),
  hiddenEvents: (): Promise<{ data: HiddenEvent[] }> =>
    axios.get("/tunelore/events/hidden"),
  untrackedArtists: (): Promise<{ data: UntrackedArtist[] }> =>
    axios.get("/tunelore/artists/untracked"),
  untrackArtist: (id: string, name: string): Promise<{ data: void }> =>
    axios.post(`/tunelore/artists/${encodeURIComponent(id)}/untrack`, { name }),
  searchArtists: (q: string): Promise<{ data: ArtistHit[] }> =>
    axios.get("/tunelore/artists/search", { params: { q } }),
  retrackArtist: (id: string): Promise<{ data: void }> =>
    axios.delete(`/tunelore/artists/${encodeURIComponent(id)}/untrack`),
  affinityPlaylists: (): Promise<{ data: AffinityPlaylist[] }> =>
    axios.get("/tunelore/affinity/playlists"),
  saveAffinityPlaylist: (
    body: AffinitySaveBody,
  ): Promise<{ data: AffinityPlaylist }> =>
    axios.post("/tunelore/affinity/playlists", body),
  buildAffinityPlaylist: (id: string): Promise<{ data: AffinityPlaylist }> =>
    axios.post(`/tunelore/affinity/playlists/${encodeURIComponent(id)}/build`),
  setAffinityInvite: (
    id: string,
    url: string | null,
  ): Promise<{ data: AffinityPlaylist }> =>
    axios.put(`/tunelore/affinity/playlists/${encodeURIComponent(id)}/invite`, {
      url,
    }),
  forgetAffinityPlaylist: (id: string): Promise<{ data: void }> =>
    axios.delete(`/tunelore/affinity/playlists/${encodeURIComponent(id)}`),
  wrappedYears: (): Promise<{ data: { years: number[]; current: number } }> =>
    axios.get("/tunelore/wrapped/years"),
  wrapped: (year: number): Promise<{ data: WrappedData }> =>
    axios.get(`/tunelore/wrapped/${year}`),
  wrappedTimeMachine: (
    year: number,
  ): Promise<{ data: { years: TimeMachineYear[] } }> =>
    axios.get(`/tunelore/wrapped/${year}/time-machine`),
  wrappedPlaylist: (
    year: number,
  ): Promise<{ data: WrappedPlaylistDto | null }> =>
    axios.get(`/tunelore/wrapped/${year}/playlist`),
  saveWrappedPlaylist: (year: number): Promise<{ data: WrappedPlaylistDto }> =>
    axios.post(`/tunelore/wrapped/${year}/playlist`),
};

const concertEvent = (key: string) =>
  `/tunelore/concerts/events/${encodeURIComponent(key)}`;

export const concertsApi = {
  liveArtist: (id: string): Promise<{ data: LiveDto }> =>
    axios.get(`/tunelore/concerts/live/artist/${encodeURIComponent(id)}`),
  liveTrack: (id: string): Promise<{ data: LiveDto }> =>
    axios.get(`/tunelore/concerts/live/track/${encodeURIComponent(id)}`),
  mine: (): Promise<{
    data: { upcoming: ConcertListItemDto[]; past: ConcertListItemDto[] };
  }> => axios.get("/tunelore/concerts"),
  status: (): Promise<{ data: { setlistfm: boolean; degoog: boolean } }> =>
    axios.get("/tunelore/concerts/status"),
  search: (params: {
    query: string;
    city?: string;
    year?: number;
    nearby: boolean;
    page?: number;
    only?: "upcoming" | "past";
  }): Promise<{ data: ConcertSearchDto }> =>
    axios.get("/tunelore/concerts/search", {
      params: { ...params, nearby: params.nearby ? "1" : "0" },
    }),
  track: (
    body: { key: string } | { eventId: string },
  ): Promise<{ data: ConcertEntryDto }> =>
    axios.post("/tunelore/concerts/track", body),
  addManual: (d: ManualConcertDraft): Promise<{ data: ConcertEntryDto }> =>
    axios.post("/tunelore/concerts/manual", d),
  editManual: (
    key: string,
    d: ManualConcertEdit,
  ): Promise<{ data: ConcertEventDto }> =>
    axios.put(`${concertEvent(key)}/manual`, d),
  updateEntry: (
    id: string,
    patch: Partial<Pick<ConcertEntryDto, "status" | "score" | "notes">>,
  ): Promise<{ data: ConcertEntryDto }> =>
    axios.patch(`/tunelore/concerts/entries/${id}`, patch),
  deleteEntry: (id: string): Promise<{ data: void }> =>
    axios.delete(`/tunelore/concerts/entries/${id}`),
  detail: (key: string): Promise<{ data: ConcertDetailDto }> =>
    axios.get(concertEvent(key)),
  fan: (key: string): Promise<{ data: { fan: FanStatsDto | null } }> =>
    axios.get(`${concertEvent(key)}/fan`),
  forecast: (
    key: string,
  ): Promise<{ data: { forecast: ForecastDto | null } }> =>
    axios.get(`${concertEvent(key)}/forecast`),
  refresh: (key: string): Promise<{ data: { result: string } }> =>
    axios.post(`${concertEvent(key)}/refresh`),
  hideStage: (key: string, venueId: string): Promise<{ data: void }> =>
    axios.post(`${concertEvent(key)}/hide-stage`, { venueId }),
  nameFestival: (key: string, name: string): Promise<{ data: unknown }> =>
    axios.put(`${concertEvent(key)}/festival`, { name }),
  unnameFestival: (key: string): Promise<{ data: unknown }> =>
    axios.delete(`${concertEvent(key)}/festival`),
  posterCandidates: (key: string): Promise<{ data: PosterCandidateDto[] }> =>
    axios.get(`${concertEvent(key)}/posters`),
  pickPoster: (
    key: string,
    imageUrl: string,
  ): Promise<{ data: { posterUrl: string | null } }> =>
    axios.post(`${concertEvent(key)}/poster`, { imageUrl }),
  uploadPoster: (
    key: string,
    file: File,
  ): Promise<{ data: { posterUrl: string | null } }> => {
    const form = new FormData();
    form.append("file", file);
    return axios.post(`${concertEvent(key)}/poster`, form);
  },
  /** false when the user went to no concerts yet (the API answers null). */
  stats: async (): Promise<{ data: ConcertStatsDto | false }> => {
    const r = await axios.get<ConcertStatsDto | null>(
      "/tunelore/concerts/stats",
    );
    return { data: r.data ?? false };
  },
  importSetlistfm: (
    username: string,
  ): Promise<{
    data: { imported: number; skipped: number; warnings: string[] };
  }> => axios.post("/tunelore/concerts/import/setlistfm", { username }),
};

/** Absolute URL of a stored poster (the API runs on its own origin). */
export function apiAsset(path: string | null): string | null {
  return path ? `${axios.defaults.baseURL ?? ""}${path}` : null;
}
