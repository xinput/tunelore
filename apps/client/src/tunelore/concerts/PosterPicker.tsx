import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  useMediaQuery,
} from "@mui/material";
import { isAxiosError } from "axios";
import { ChangeEvent, useEffect, useState } from "react";

import Loader from "../../components/Loader";
import { concertsApi } from "../api";
import type { PosterCandidateDto } from "../types";
import { NOT_OWNER } from "./editError";

import s from "./index.module.css";

interface Props {
  eventKey: string;
  open: boolean;
  searchEnabled: boolean;
  onClose: () => void;
  onChanged: () => void;
  onError: (message: string) => void;
}

/** "Find poster": web hits and the headliner's picture to pick from, or an upload. */
export default function PosterPicker({
  eventKey,
  open,
  searchEnabled,
  onClose,
  onChanged,
  onError,
}: Props) {
  const [candidates, setCandidates] = useState<PosterCandidateDto[] | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const phone = useMediaQuery("(max-width: 600px)");

  useEffect(() => {
    if (!open || !searchEnabled) return;
    let cancelled = false;
    setCandidates(null);
    concertsApi
      .posterCandidates(eventKey)
      .then((r) => !cancelled && setCandidates(r.data))
      .catch(() => !cancelled && setCandidates([]));
    return () => {
      cancelled = true;
    };
  }, [open, eventKey, searchEnabled]);

  const run = async (call: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await call();
      onChanged();
      onClose();
    } catch (e) {
      const status = isAxiosError(e) ? e.response?.status : undefined;
      onError(
        status === 413
          ? "The image is larger than 10 MB."
          : status === 403
            ? NOT_OWNER
            : "That image could not be loaded.",
      );
    } finally {
      setBusy(false);
    }
  };

  const upload = (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    // Cleared so picking the same file again fires onChange again
    if (file) {
      void run(() => concertsApi.uploadPoster(eventKey, file)).finally(() => {
        input.value = "";
      });
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      fullScreen={phone}
      maxWidth="md">
      <DialogTitle>Find poster</DialogTitle>
      <DialogContent>
        {!searchEnabled && (
          <p className={s.note}>
            Poster search isn't set up on this server. You can still upload one.
          </p>
        )}
        {searchEnabled && candidates === null && <Loader />}
        {candidates && candidates.length === 0 && (
          <p className={s.note}>No posters found.</p>
        )}
        <div className={s.posterGrid}>
          {candidates?.map((c) => (
            <button
              key={c.imageUrl}
              type="button"
              className={s.posterChoice}
              disabled={busy}
              title={c.title}
              onClick={() =>
                void run(() => concertsApi.pickPoster(eventKey, c.imageUrl))
              }>
              <img src={c.thumbnail} alt={c.title} loading="lazy" />
            </button>
          ))}
        </div>
      </DialogContent>
      <DialogActions>
        <Button component="label" disabled={busy}>
          Upload image
          <input hidden type="file" accept="image/*" onChange={upload} />
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </DialogActions>
    </Dialog>
  );
}
