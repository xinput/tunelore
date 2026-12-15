import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
} from "@mui/material";
import { useState } from "react";

import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { concertsApi } from "../api";
import type { ConcertEventDto } from "../types";
import { editErrorMessage } from "./editError";

/**
 * Name a show as a festival, e.g. a Vainstream day that setlist.fm lists
 * under its headliner's tour. Each festival day stays its own entry.
 */
export default function FestivalNameDialog({
  event,
  open,
  onClose,
  onSaved,
}: {
  event: ConcertEventDto;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const named = Boolean(event.originalTitle);
  const [name, setName] = useState(named ? event.title : "");
  const [busy, setBusy] = useState(false);
  const dispatch = useAppDispatch();

  const run = async (call: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await call();
      onSaved();
      onClose();
    } catch (e) {
      dispatch(
        alertMessage({
          level: "error",
          message: editErrorMessage(e, "Could not save the festival name."),
        }),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>
        {named ? "Rename festival" : "This was a festival"}
      </DialogTitle>
      <DialogContent>
        <TextField
          autoFocus
          fullWidth
          margin="dense"
          label="Festival name"
          placeholder="Vainstream Rockfest 2026"
          value={name}
          onChange={(e) => setName(e.target.value)}
          helperText="Shown instead of the tour name. The poster search uses it too."
        />
      </DialogContent>
      <DialogActions>
        {named && (
          <Button
            color="inherit"
            disabled={busy}
            onClick={() =>
              void run(() => concertsApi.unnameFestival(event.key))
            }>
            Not a festival
          </Button>
        )}
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={busy || !name.trim()}
          onClick={() =>
            void run(() => concertsApi.nameFestival(event.key, name.trim()))
          }>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}
