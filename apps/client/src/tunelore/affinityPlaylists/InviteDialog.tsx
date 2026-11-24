import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  TextField,
} from "@mui/material";
import { useEffect, useState } from "react";

import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { tuneloreApi } from "../api";
import type { AffinityPlaylist } from "../types";

interface InviteDialogProps {
  playlist: AffinityPlaylist | null;
  onClose: () => void;
  onSaved: (playlist: AffinityPlaylist) => void;
}

/**
 * The creator pastes the link from Spotify's "Invite collaborators" so the
 * other members can join the collaborative playlist from Tunelore. The Web
 * API cannot create invite links, so this step stays manual.
 */
export default function InviteDialog({
  playlist,
  onClose,
  onSaved,
}: InviteDialogProps) {
  const dispatch = useAppDispatch();
  const [url, setUrl] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setUrl("");
    setInvalid(false);
  }, [playlist?.id]);

  const save = async (value: string | null) => {
    if (!playlist) {
      return;
    }
    setBusy(true);
    try {
      const { data } = await tuneloreApi.setAffinityInvite(playlist.id, value);
      onSaved(data);
      onClose();
    } catch (e) {
      const status = (e as { response?: { status?: number } })?.response
        ?.status;
      if (status === 400) {
        setInvalid(true);
      } else {
        console.error(e);
        dispatch(
          alertMessage({
            level: "error",
            message: "Could not save the invite link",
          }),
        );
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={playlist !== null} onClose={onClose} fullWidth>
      <DialogTitle>Invite link for {playlist?.name}</DialogTitle>
      <DialogContent>
        <DialogContentText>
          In Spotify, open the playlist, tap ⋯ → Invite collaborators and copy
          the link. Members see a Join button here. Spotify links expire after 7
          days.
        </DialogContentText>
        <TextField
          autoFocus
          fullWidth
          margin="dense"
          label="Spotify invite link"
          value={url}
          error={invalid}
          helperText={
            invalid ? "Paste the Spotify link for this playlist" : undefined
          }
          onChange={(e) => {
            setUrl(e.target.value);
            setInvalid(false);
          }}
        />
      </DialogContent>
      <DialogActions>
        {playlist?.invite && (
          <Button
            color="inherit"
            disabled={busy}
            onClick={() => void save(null)}>
            Remove link
          </Button>
        )}
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={busy || url.trim() === ""}
          onClick={() => void save(url.trim())}>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}
