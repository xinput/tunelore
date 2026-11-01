import { IosShare } from "@mui/icons-material";
import { Button, Dialog, DialogContent } from "@mui/material";
import { useEffect, useRef, useState } from "react";

import { SLIDE_HEIGHT, SLIDE_WIDTH } from "../wrapped/share";
import { type Artwork, loadArtwork } from "./artwork";
import { songFileName, splitTitle } from "./song";
import SongCard from "./SongCard";
import { closeShareSong, type SongToShare, useSongToShare } from "./store";
import { usePreviewScale, useShareImage } from "./useShareImage";

import s from "./index.module.css";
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
  const cardRef = useRef<HTMLDivElement>(null);
  const [artwork, setArtwork] = useState<Artwork | null>(null);
  const [artworkDone, setArtworkDone] = useState(false);
  const [coverDone, setCoverDone] = useState(false);
  const scale = usePreviewScale();
  const { share, sharing } = useShareImage(closeShareSong);

  const coverUrl = song.album.images[0]?.url ?? null;
  const artists = song.artists.map((a) => a.name);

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
          onClick={() =>
            void share(
              cardRef.current,
              songFileName(artists[0] ?? "", splitTitle(song.track.name).title),
              song.track.name,
            )
          }>
          {sharing ? "Creating…" : "Share"}
        </Button>
      </div>
    </>
  );
}
