import { api } from "../../../apis/api";
import { myAsyncThunk } from "../../tools";
import { alertMessage } from "../message/reducer";
import { Playlist, PlaylistContext } from "./types";

export const fetchPlaylists = myAsyncThunk<Playlist[], void>(
  "@playlist/fetch",
  async () => (await api.getPlaylists()).data,
);

type AddToPlaylistPayload =
  | { id: string; context: PlaylistContext }
  | { id: undefined; name: string; context: PlaylistContext };

export const addToPlaylist = myAsyncThunk<void, AddToPlaylistPayload>(
  "@playlist/add",
  async (payload, tapi) => {
    try {
      await api.addToPlaylist(
        payload.id,
        "name" in payload ? payload.name : undefined,
        payload.context,
      );
      tapi.dispatch(
        alertMessage({
          level: "success",
          message: payload.id
            ? "Songs added to the playlist"
            : "Playlist created",
        }),
      );
      tapi.dispatch(fetchPlaylists()).catch(console.error);
    } catch (e) {
      console.error(e);
      tapi.dispatch(
        alertMessage({
          level: "error",
          message: payload.id
            ? "Could not add the songs to the playlist"
            : "Could not create the playlist",
        }),
      );
      throw e;
    }
  },
);
