import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
} from "@mui/material";
import { isAxiosError } from "axios";
import { ChangeEvent, useEffect, useState } from "react";

import Loader from "../../components/Loader";
import { concertsApi } from "../api";
import type { PosterCandidateDto } from "../types";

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

  useEffect(() => {
    if (!open || !searchEnabled) return;
    setCandidates(null);
    concertsApi
      .posterCandidates(eventKey)
      .then((r) => setCandidates(r.data))
      .catch(() => setCandidates([]));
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
          : "That image could not be loaded.",
      );
    } finally {
      setBusy(false);
    }
  };

  const upload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void run(() => concertsApi.uploadPoster(eventKey, file));
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>Find poster</DialogTitle>
      <DialogContent>
        {!searchEnabled && (
          <p className={s.note}>
            Poster search needs DEGOOG_URL on the server. You can still upload
            one.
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
