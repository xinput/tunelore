import { Button, SwipeableDrawer, Typography } from "@mui/material";
import { useMemo, useState } from "react";

import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { tuneloreApi } from "../api";
import type { TuneloreFeed } from "../common/useTuneloreFeed";
import type { UntrackedArtist } from "../types";
import {
  ignoredIdSet,
  recommendedRows,
  spotifyArtistUrl,
  type RecommendedArtist,
} from "./recommended";

import s from "./index.module.css";

interface RecommendedSheetProps {
  open: boolean;
  onClose: () => void;
  list: RecommendedArtist[];
  ignored: TuneloreFeed<UntrackedArtist[]>;
}

/** Bottom sheet with last build's recommended artists, each with "Ignore". */
export default function RecommendedSheet({
  open,
  onClose,
  list,
  ignored,
}: RecommendedSheetProps) {
  const dispatch = useAppDispatch();
  const [busy, setBusy] = useState(false);
  const [justIgnored, setJustIgnored] = useState<Set<string>>(new Set());
  const ignoredIds = useMemo(
    () => ignoredIdSet(ignored.data, justIgnored),
    [ignored.data, justIgnored],
  );
  const rows = recommendedRows(list, ignoredIds);

  const ignore = async (artist: RecommendedArtist) => {
    setBusy(true);
    try {
      await tuneloreApi.untrackArtist(artist.artistId, artist.artistName);
      setJustIgnored((current) => new Set(current).add(artist.artistId));
      ignored.mutate((current) =>
        [
          ...current,
          { ...artist, at: new Date().toISOString(), inLibrary: false },
        ].sort((a, b) => a.artistName.localeCompare(b.artistName)),
      );
    } catch {
      dispatch(
        alertMessage({ level: "error", message: "Could not ignore artist" }),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <SwipeableDrawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      // Swipe down closes the sheet
      onOpen={() => {}}
      disableSwipeToOpen
      disableDiscovery>
      <div className={s.sheet}>
        <div className={s.handle} aria-hidden />
        <div>
          <Typography variant="h6" sx={{ fontWeight: 700 }}>
            Recommended last build
          </Typography>
          <Typography color="text.secondary" variant="body2">
            Ignored artists are never recommended again.
          </Typography>
        </div>
        <div className={s.sheetList}>
          {rows.length === 0 && (
            <Typography color="text.secondary">
              Every recommended artist is ignored.
            </Typography>
          )}
          {rows.map((a) => (
            <div key={a.artistId} className={s.artistRow}>
              <a
                className={s.artistName}
                href={spotifyArtistUrl(a.artistId)}
                target="_blank"
                rel="noreferrer">
                {a.artistName}
              </a>
              <Button
                size="small"
                disabled={busy}
                aria-label={`Ignore ${a.artistName}`}
                onClick={() => void ignore(a)}>
                Ignore
              </Button>
            </div>
          ))}
        </div>
      </div>
    </SwipeableDrawer>
  );
}
