import { Button } from "@mui/material";
import { useMemo, useState } from "react";

import Text from "../../components/Text";
import SettingLine from "../../scenes/Settings/SettingLine";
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

interface RecommendedArtistsProps {
  list: RecommendedArtist[];
  ignored: TuneloreFeed<UntrackedArtist[]>;
}

/** Last build's recommended artists, each with an "Ignore" button. */
export default function RecommendedArtists({
  list,
  ignored,
}: RecommendedArtistsProps) {
  const dispatch = useAppDispatch();
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [justIgnored, setJustIgnored] = useState<Set<string>>(new Set());
  const ignoredIds = useMemo(
    () => ignoredIdSet(ignored.data, justIgnored),
    [ignored.data, justIgnored],
  );
  const { rows, hiddenCount } = recommendedRows(list, ignoredIds, showAll);

  if (rows.length === 0) {
    return null;
  }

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
    <>
      <Text size="normal" className={s.label}>
        Recommended last build
      </Text>
      {rows.map((a) => (
        <SettingLine
          key={a.artistId}
          left={
            <a
              href={spotifyArtistUrl(a.artistId)}
              target="_blank"
              rel="noreferrer">
              {a.artistName}
            </a>
          }
          right={
            <Button
              size="small"
              disabled={busy}
              aria-label={`Ignore ${a.artistName}`}
              onClick={() => void ignore(a)}>
              Ignore
            </Button>
          }
        />
      ))}
      {hiddenCount > 0 && (
        <Button size="small" onClick={() => setShowAll(true)}>
          Show all
        </Button>
      )}
    </>
  );
}
