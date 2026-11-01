import { IosShare } from "@mui/icons-material";
import {
  Button,
  Dialog,
  DialogContent,
  FormControlLabel,
  Switch,
} from "@mui/material";
import { useEffect, useMemo, useRef, useState } from "react";

import { concertsApi } from "../api";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import { isPast } from "../concerts/status";
import { type Artwork, loadArtwork } from "../shareSong/artwork";
import { usePreviewScale, useShareImage } from "../shareSong/useShareImage";
import type { ConcertEventDto } from "../types";
import { SLIDE_HEIGHT, SLIDE_WIDTH } from "../wrapped/share";
import {
  concertFileName,
  concertNumber,
  countdown,
  POSTER_BOX,
  setlistTeaser,
} from "./card";
import ConcertCard from "./ConcertCard";

import song from "../shareSong/index.module.css";
import s from "./index.module.css";

export interface ConcertToShare {
  event: ConcertEventDto;
  /** Absolute poster URL (apiAsset), or null. */
  posterUrl: string | null;
  /** Out of 10. */
  score: number | null;
}

/** "I'm going" before the show, "I was there" after it. */
export default function ShareConcertDialog({
  concert,
  open,
  onClose,
}: {
  concert: ConcertToShare;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      slotProps={{ paper: { sx: { background: "var(--tl-bg-raised)" } } }}>
      <DialogContent sx={{ p: 2 }}>
        {open && <ShareConcert concert={concert} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

/** Height of the "Show setlist" row under the preview. */
const OPTION_HEIGHT = 52;

function ShareConcert({
  concert,
  onClose,
}: {
  concert: ConcertToShare;
  onClose: () => void;
}) {
  const { event, posterUrl, score } = concert;
  const now = useMemo(() => new Date(), []);
  const variant = isPast(event, now) ? "went" : "going";
  const teaser = variant === "went" ? setlistTeaser(event) : null;
  const { data: mine } = useTuneloreFeed(concertsApi.mine);
  const number = mine ? concertNumber(mine.past, event.key) : null;

  const cardRef = useRef<HTMLDivElement>(null);
  const [artwork, setArtwork] = useState<Artwork | null>(null);
  const [artworkDone, setArtworkDone] = useState(false);
  const [posterDone, setPosterDone] = useState(false);
  const [showSetlist, setShowSetlist] = useState(true);
  const scale = usePreviewScale(teaser ? OPTION_HEIGHT : 0);
  const { share, sharing, reset } = useShareImage(onClose);

  useEffect(() => {
    if (!posterUrl) {
      setArtworkDone(true);
      setPosterDone(true);
      return;
    }
    let live = true;
    loadArtwork(posterUrl, POSTER_BOX[variant], true)
      .then((a) => live && setArtwork(a))
      .catch(console.error)
      .finally(() => live && setArtworkDone(true));
    return () => {
      live = false;
    };
  }, [posterUrl, variant]);

  // The <img> unmounts once the baked poster is in, maybe before it loaded.
  const canShare = artworkDone && (artwork !== null || posterDone);

  return (
    <>
      <div
        className={song.frame}
        style={{ width: SLIDE_WIDTH * scale, height: SLIDE_HEIGHT * scale }}>
        <ConcertCard
          ref={cardRef}
          variant={variant}
          event={event}
          posterUrl={posterUrl}
          artwork={artwork}
          onPosterLoad={() => setPosterDone(true)}
          countdown={countdown(event, now)}
          score={score}
          number={number}
          teaser={showSetlist ? teaser : null}
          style={{ transform: `scale(${scale})`, transformOrigin: "top left" }}
        />
      </div>
      {teaser && (
        <FormControlLabel
          className={s.option}
          labelPlacement="start"
          label="Show setlist"
          control={
            <Switch
              checked={showSetlist}
              onChange={(_, v) => {
                setShowSetlist(v);
                reset();
              }}
            />
          }
        />
      )}
      <div className={song.actions}>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          startIcon={<IosShare />}
          disabled={!canShare || sharing}
          onClick={() =>
            void share(
              cardRef.current,
              concertFileName(event.title),
              event.title,
            )
          }>
          {sharing ? "Creating…" : "Share"}
        </Button>
      </div>
    </>
  );
}
