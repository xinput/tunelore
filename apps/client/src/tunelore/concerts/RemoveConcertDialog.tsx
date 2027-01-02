import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
} from "@mui/material";

interface RemoveConcertDialogProps {
  open: boolean;
  /** The answer to "Did you go?", instead of a plain removal. */
  didntGo: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

/** Both ways to delete a concert entry ask first: its notes cannot be restored. */
export default function RemoveConcertDialog({
  open,
  didntGo,
  busy,
  onClose,
  onConfirm,
}: RemoveConcertDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      aria-labelledby="remove-concert-title">
      <DialogTitle id="remove-concert-title">
        {didntGo ? "Didn't go?" : "Remove from My concerts?"}
      </DialogTitle>
      <DialogContent>
        <DialogContentText>
          {didntGo
            ? "Tunelore removes this concert from My concerts. Your notes for it are deleted."
            : "Your rating and notes for this concert are deleted."}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="contained"
          color="error"
          disabled={busy}
          onClick={onConfirm}>
          Remove
        </Button>
      </DialogActions>
    </Dialog>
  );
}
