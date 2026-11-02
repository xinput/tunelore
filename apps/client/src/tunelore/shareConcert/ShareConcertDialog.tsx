import { IosShare } from "@mui/icons-material";
import {
  Button,
  Chip,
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
  GOING_STYLES,
  type GoingStyle,
  loadGoingStyle,
  POSTER_BOX,
  saveGoingStyle,
  setlistTeaser,
  upcomingNumber,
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
/** Height of the look chips under the "going" preview. */
const LOOKS_HEIGHT = 44;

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
  const number = !mine
    ? null
    : variant === "went"
      ? concertNumber(mine.past, event.key)
      : upcomingNumber(mine, event.key);
  const { data: fanData } = useTuneloreFeed(
    () => concertsApi.fan(event.key),
    [event.key],
  );
  const fan = fanData?.fan ?? null;
  const { data: forecastData } = useTuneloreFeed(
    () =>
      variant === "going"
        ? concertsApi.forecast(event.key)
        : Promise.resolve({ data: { forecast: null } }),
    [event.key, variant],
  );
  const forecast = forecastData?.forecast ?? null;
  const looks =
    variant === "going"
      ? GOING_STYLES.map((o) => o.value).filter(
          (v) =>
            (v !== "firstPlay" || fan !== null) &&
            (v !== "forecast" || forecast !== null),
        )
      : [];
  // A saved data look waits for its data, then shows.
  const [picked, setLook] = useState<GoingStyle>(loadGoingStyle);
  const look = looks.includes(picked) ? picked : "countdown";
  const box = POSTER_BOX[variant === "went" ? "went" : look];

  const cardRef = useRef<HTMLDivElement>(null);
  const [artwork, setArtwork] = useState<Artwork | null>(null);
  const [artworkDone, setArtworkDone] = useState(false);
  const [posterDone, setPosterDone] = useState(false);
  const [showSetlist, setShowSetlist] = useState(true);
  const scale = usePreviewScale(
    (teaser ? OPTION_HEIGHT : 0) + (looks.length > 1 ? LOOKS_HEIGHT : 0),
  );
  const { share, sharing, reset } = useShareImage(onClose);

  useEffect(() => {
    if (!posterUrl) {
      setArtworkDone(true);
      setPosterDone(true);
      return;
    }
    let live = true;
    // Each look has its own poster box: bake the poster again.
    setArtwork(null);
    setArtworkDone(false);
    setPosterDone(false);
    loadArtwork(posterUrl, box, true)
      .then((a) => live && setArtwork(a))
      .catch(console.error)
      .finally(() => live && setArtworkDone(true));
    return () => {
      live = false;
    };
  }, [posterUrl, box]);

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
          look={look}
          event={event}
          posterUrl={posterUrl}
          artwork={artwork}
          onPosterLoad={() => setPosterDone(true)}
          countdown={countdown(event, now)}
          fan={fan}
          forecast={forecast}
          score={score}
          number={number}
          teaser={showSetlist ? teaser : null}
          style={{ transform: `scale(${scale})`, transformOrigin: "top left" }}
        />
      </div>
      {looks.length > 1 && (
        <div className={s.looks} role="group" aria-label="Card look">
          {GOING_STYLES.filter((o) => looks.includes(o.value)).map((o) => (
            <Chip
              key={o.value}
              label={o.label}
              color={o.value === look ? "primary" : "default"}
              variant={o.value === look ? "filled" : "outlined"}
              aria-pressed={o.value === look}
              onClick={() => {
                setLook(o.value);
                saveGoingStyle(o.value);
                reset();
              }}
            />
          ))}
        </div>
      )}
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
