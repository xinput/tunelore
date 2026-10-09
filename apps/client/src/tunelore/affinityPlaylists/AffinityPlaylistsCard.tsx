import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
} from "@mui/material";
import { useEffect, useState } from "react";

import Text from "../../components/Text";
import TitleCard from "../../components/TitleCard";
import { DateFormatter } from "../../services/date";
import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { affinityErrorMessage, affinitySummary } from "../affinity";
import { tuneloreApi } from "../api";
import type { AffinityPlaylist } from "../types";
import { spotifyPlaylistUrl } from "../weekly";

import s from "./index.module.css";

/** "Your affinity playlists" on the Affinity page; hidden when empty. */
export default function AffinityPlaylistsCard() {
  const dispatch = useAppDispatch();
  const [list, setList] = useState<AffinityPlaylist[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [forgetting, setForgetting] = useState<AffinityPlaylist | null>(null);

  useEffect(() => {
    tuneloreApi
      .affinityPlaylists()
      .then(({ data }) => setList(data))
      .catch(console.error);
  }, []);

  const update = async (playlist: AffinityPlaylist) => {
    setBusyId(playlist.id);
    try {
      const { data } = await tuneloreApi.buildAffinityPlaylist(playlist.id);
      setList((old) => old.map((p) => (p.id === data.id ? data : p)));
      dispatch(
        alertMessage({
          level: "success",
          message: `Playlist updated · ${data.lastTrackCount} tracks`,
        }),
      );
    } catch (e) {
      console.error(e);
      dispatch(
        alertMessage({ level: "error", message: affinityErrorMessage(e) }),
      );
    } finally {
      setBusyId(null);
    }
  };

  const forget = async (playlist: AffinityPlaylist) => {
    setForgetting(null);
    try {
      await tuneloreApi.forgetAffinityPlaylist(playlist.id);
      setList((old) => old.filter((p) => p.id !== playlist.id));
    } catch (e) {
      console.error(e);
      dispatch(
        alertMessage({
          level: "error",
          message: "Could not forget the playlist",
        }),
      );
    }
  };

  if (list.length === 0) {
    return null;
  }

  return (
    <TitleCard title="Your affinity playlists" className={s.card}>
      {list.map((p) => (
        <div key={p.id} className={s.row}>
          <div className={s.info}>
            <Text size="normal" className={s.name}>
              {p.name}
            </Text>
            <Text size="small" greyed>
              {affinitySummary(p.mode, p.interval)}
              {p.lastBuiltAt &&
                ` · Updated ${DateFormatter.toWeekdayDayMonthTime(new Date(p.lastBuiltAt), false)}`}
            </Text>
          </div>
          <div className={s.rowActions}>
            <Button disabled={busyId === p.id} onClick={() => void update(p)}>
              Update
            </Button>
            {p.playlistId && (
              <Button
                href={spotifyPlaylistUrl(p.playlistId)}
                target="_blank"
                rel="noreferrer">
                Open
              </Button>
            )}
            <Button color="inherit" onClick={() => setForgetting(p)}>
              Forget
            </Button>
          </div>
        </div>
      ))}
      <Dialog open={forgetting !== null} onClose={() => setForgetting(null)}>
        <DialogTitle>Forget {forgetting?.name}?</DialogTitle>
        <DialogContent>
          Tunelore stops updating this playlist. It stays in Spotify.
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setForgetting(null)}>Cancel</Button>
          <Button
            color="error"
            onClick={() => forgetting && void forget(forgetting)}>
            Forget
          </Button>
        </DialogActions>
      </Dialog>
    </TitleCard>
  );
}
