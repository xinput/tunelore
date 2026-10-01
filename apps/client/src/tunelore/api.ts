import Axios from "axios";

import type {
  ArtistRadar,
  EventFeedItem,
  ReleaseFeedItem,
  SettingsPatch,
  SettingsResponse,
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
    if (error.response && error.response.status === 401 && !isRadar) {
      window.location.pathname = "/login";
    }
    return Promise.reject(error);
  },
);

// The artist page forwards the share token of guests.
const token = () => new URLSearchParams(window.location.search).get("token");

export const tuneloreApi = {
  releases: (): Promise<{ data: ReleaseFeedItem[] }> =>
    axios.get("/tunelore/releases"),
  events: (): Promise<{ data: EventFeedItem[] }> =>
    axios.get("/tunelore/events"),
  artistRadar: (id: string): Promise<{ data: ArtistRadar }> =>
    axios.get(`/tunelore/artist/${encodeURIComponent(id)}/radar`, {
      params: { token: token() ?? undefined },
    }),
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
  testNotification: (): Promise<{ data: unknown }> =>
    axios.post("/tunelore/notify/test"),
  playAlbum: (uri: string): Promise<{ data: void }> =>
    axios.post("/tunelore/play", { uri }),
  sync: (): Promise<{ data: void }> => axios.post("/tunelore/sync"),
};
