import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
} from "@mui/material";
import { useCallback, useEffect, useRef, useState } from "react";

import Text from "../../components/Text";
import TitleCard from "../../components/TitleCard";
import { DateFormatter } from "../../services/date";
import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import {
  affinityErrorMessage,
  affinitySummary,
  inviteHint,
  liveInvite,
} from "../affinity";
import { tuneloreApi } from "../api";
import type { AffinityPlaylist } from "../types";
import { spotifyPlaylistUrl } from "../weekly";
import InviteDialog from "./InviteDialog";

import s from "./index.module.css";

const formatDay = (d: Date) => DateFormatter.toWeekdayDayMonth(d, false);

/**
 * "Affinity playlists" on the Affinity page: every playlist the user is part
 * of, whoever created it; hidden when empty, a retry line when the list
 * fails to load. Every member can update one
 * (it is written to the creator's Spotify account); only the creator can
 * forget it. The playlist is collaborative: the creator pastes Spotify's
 * invite link and members join it from here.
 */
export default function AffinityPlaylistsCard() {
  const dispatch = useAppDispatch();
  const [list, setList] = useState<AffinityPlaylist[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  /** The playlist the Forget dialog asks about; kept while the dialog closes. */
  const [forgetting, setForgetting] = useState<AffinityPlaylist | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [forgetBusy, setForgetBusy] = useState(false);
  // Guards a double click before the busy state renders.
  const forgetRunning = useRef(false);
  const [inviting, setInviting] = useState<AffinityPlaylist | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(() => {
    setLoadFailed(false);
    return tuneloreApi
      .affinityPlaylists()
      .then(({ data }) => setList(data))
      .catch((e) => {
        console.error(e);
        setLoadFailed(true);
      });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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

  const askForget = (playlist: AffinityPlaylist) => {
    setForgetting(playlist);
    setConfirmOpen(true);
  };

  const closeConfirm = () => {
    if (!forgetRunning.current) setConfirmOpen(false);
  };

  const forget = async (playlist: AffinityPlaylist) => {
    if (forgetRunning.current) return;
    forgetRunning.current = true;
    setForgetBusy(true);
    try {
      await tuneloreApi.forgetAffinityPlaylist(playlist.id);
      setConfirmOpen(false);
      setList((old) => old.filter((p) => p.id !== playlist.id));
    } catch (e) {
      console.error(e);
      dispatch(
        alertMessage({
          level: "error",
          message: "Could not forget the playlist",
        }),
      );
    } finally {
      forgetRunning.current = false;
      setForgetBusy(false);
    }
  };

  if (loadFailed) {
    return (
      <TitleCard title="Affinity playlists" className={s.card}>
        <div className={s.row} role="alert">
          <Text size="small" greyed>
            Could not load your affinity playlists.
          </Text>
          <Button onClick={() => void load()}>Retry</Button>
        </div>
      </TitleCard>
    );
  }

  if (list.length === 0) {
    return null;
  }

  return (
    <TitleCard title="Affinity playlists" className={s.card}>
      {list.map((p) => (
        <div key={p.id} className={s.row}>
          <div className={s.info}>
            <Text size="normal" className={s.name}>
              {p.name}
            </Text>
            <Text size="small" greyed>
              {!p.mine && `By ${p.owner.username} · `}
              {affinitySummary(p.mode, p.interval)}
              {p.lastBuiltAt &&
                ` · Updated ${DateFormatter.toWeekdayDayMonthTime(new Date(p.lastBuiltAt), false)}`}
            </Text>
            <Text size="small" greyed>
              {inviteHint(p, formatDay)}
            </Text>
          </div>
          <div className={s.rowActions}>
            <Button disabled={busyId === p.id} onClick={() => void update(p)}>
              Update
            </Button>
            {!p.mine && liveInvite(p) && (
              <Button href={liveInvite(p)!} target="_blank" rel="noreferrer">
                Join
              </Button>
            )}
            {p.playlistId && (
              <Button
                href={spotifyPlaylistUrl(p.playlistId)}
                target="_blank"
                rel="noreferrer">
                Open
              </Button>
            )}
            {p.mine && p.playlistId && p.users.length > 1 && (
              <Button onClick={() => setInviting(p)}>Invite link</Button>
            )}
            {p.mine && (
              <Button color="inherit" onClick={() => askForget(p)}>
                Forget
              </Button>
            )}
          </div>
        </div>
      ))}
      <InviteDialog
        playlist={inviting}
        onClose={() => setInviting(null)}
        onSaved={(data) =>
          setList((old) => old.map((p) => (p.id === data.id ? data : p)))
        }
      />
      <Dialog
        open={confirmOpen}
        onClose={closeConfirm}
        slotProps={{ transition: { onExited: () => setForgetting(null) } }}>
        <DialogTitle>Forget {forgetting?.name}?</DialogTitle>
        <DialogContent>
          Tunelore stops updating this playlist. It stays in Spotify.
        </DialogContent>
        <DialogActions>
          <Button disabled={forgetBusy} onClick={closeConfirm}>
            Cancel
          </Button>
          <Button
            color="error"
            disabled={forgetBusy}
            onClick={() => forgetting && void forget(forgetting)}>
            {forgetBusy ? "Forgetting…" : "Forget"}
          </Button>
        </DialogActions>
      </Dialog>
    </TitleCard>
  );
}
