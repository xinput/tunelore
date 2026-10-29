import { IosShare } from "@mui/icons-material";
import { Button, Dialog, DialogContent } from "@mui/material";
import { useEffect, useRef, useState } from "react";

import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import {
  exportSlide,
  shareOrDownload,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
} from "../wrapped/share";
import { type Artwork, loadArtwork } from "./artwork";
import { songFileName, splitTitle } from "./song";
import SongCard from "./SongCard";
import { closeShareSong, type SongToShare, useSongToShare } from "./store";

import s from "./index.module.css";

/** Room the dialog chrome and buttons take around the preview. */
const CHROME_W = 64;
const CHROME_H = 150;

function previewScale(): number {
  return Math.min(
    1,
    (window.innerWidth - CHROME_W) / SLIDE_WIDTH,
    (window.innerHeight - CHROME_H) / SLIDE_HEIGHT,
  );
}

/** Mounted once in App; track menus open it with openShareSong. */
export default function ShareSongDialog() {
  const song = useSongToShare();
  return (
    <Dialog
      open={song !== null}
      onClose={closeShareSong}
      slotProps={{ paper: { sx: { background: "var(--tl-bg-raised)" } } }}>
      <DialogContent sx={{ p: 2 }}>
        {song && <ShareSong key={song.track.id} song={song} />}
      </DialogContent>
    </Dialog>
  );
}

function ShareSong({ song }: { song: SongToShare }) {
  const dispatch = useAppDispatch();
  const cardRef = useRef<HTMLDivElement>(null);
  const [artwork, setArtwork] = useState<Artwork | null>(null);
  const [artworkDone, setArtworkDone] = useState(false);
  const [coverDone, setCoverDone] = useState(false);
  const [sharing, setSharing] = useState(false);
  /** An image the browser refused to share without a fresh tap. */
  const [ready, setReady] = useState<Blob | null>(null);
  const [scale, setScale] = useState(previewScale);

  const coverUrl = song.album.images[0]?.url ?? null;
  const artists = song.artists.map((a) => a.name);

  useEffect(() => {
    const onResize = () => setScale(previewScale());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!coverUrl) {
      setArtworkDone(true);
      setCoverDone(true);
      return;
    }
    let live = true;
    loadArtwork(coverUrl)
      .then((a) => live && setArtwork(a))
      .catch(console.error)
      .finally(() => live && setArtworkDone(true));
    return () => {
      live = false;
    };
  }, [coverUrl]);

  // The <img> unmounts once the baked cover is in, maybe before it loaded.
  const canShare = artworkDone && (artwork !== null || coverDone);

  const share = async () => {
    if (!cardRef.current) return;
    setSharing(true);
    try {
      const blob = ready ?? (await exportSlide(cardRef.current));
      const result = await shareOrDownload(
        blob,
        songFileName(artists[0] ?? "", splitTitle(song.track.name).title),
        song.track.name,
      );
      setReady(result === "blocked" ? blob : null);
      if (result === "blocked") {
        dispatch(
          alertMessage({
            level: "info",
            message: "Image ready. Tap Share again to send it.",
          }),
        );
      } else if (result === "downloaded") {
        dispatch(alertMessage({ level: "success", message: "Image saved" }));
      }
      if (result === "shared" || result === "downloaded") closeShareSong();
    } catch (e) {
      console.error(e);
      dispatch(
        alertMessage({ level: "error", message: "Could not create the image" }),
      );
    } finally {
      setSharing(false);
    }
  };

  return (
    <>
      <div
        className={s.frame}
        style={{ width: SLIDE_WIDTH * scale, height: SLIDE_HEIGHT * scale }}>
        <SongCard
          ref={cardRef}
          name={song.track.name}
          artists={artists}
          album={song.album.name}
          year={song.album.release_date?.slice(0, 4) ?? ""}
          coverUrl={coverUrl}
          artwork={artwork}
          onCoverLoad={() => setCoverDone(true)}
          style={{ transform: `scale(${scale})`, transformOrigin: "top left" }}
        />
      </div>
      <div className={s.actions}>
        <Button onClick={closeShareSong}>Cancel</Button>
        <Button
          variant="contained"
          startIcon={<IosShare />}
          disabled={!canShare || sharing}
          onClick={() => void share()}>
          {sharing ? "Creating…" : "Share"}
        </Button>
      </div>
    </>
  );
}
