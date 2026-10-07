import { Button } from "@mui/material";
import { useState } from "react";

import Text from "../../components/Text";
import TitleCard from "../../components/TitleCard";
import SettingLine from "../../scenes/Settings/SettingLine";
import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { tuneloreApi } from "../api";
import ArtistLink from "../common/ArtistLink";
import type { TuneloreFeed } from "../common/useTuneloreFeed";
import type { UntrackedArtist } from "../types";
import IgnoreArtistSearch from "./IgnoreArtistSearch";
import { spotifyArtistUrl } from "./recommended";

import s from "./index.module.css";

interface UntrackedArtistsProps {
  feed: TuneloreFeed<UntrackedArtist[]>;
}

/** Ignored artists (no Radar tracking, never recommended), with a way to undo it. */
export default function UntrackedArtists({ feed }: UntrackedArtistsProps) {
  const dispatch = useAppDispatch();
  const { data, error, mutate } = feed;
  const [busy, setBusy] = useState(false);

  const retrack = async (artistId: string) => {
    setBusy(true);
    try {
      await tuneloreApi.retrackArtist(artistId);
      mutate((list) => list.filter((a) => a.artistId !== artistId));
    } catch {
      dispatch(
        alertMessage({
          level: "error",
          message: "Could not stop ignoring artist",
        }),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <TitleCard title="Ignored artists">
      <IgnoreArtistSearch feed={feed} />
      {error && <Text size="normal">Could not load ignored artists.</Text>}
      {data && data.length === 0 && (
        <Text size="normal" greyed>
          No ignored artists. Search above, use "Ignore artist" in an artist's
          menu, or review the weekly playlist's recommendations. No release or
          concert alerts, and never recommended.
        </Text>
      )}
      {data && data.length > 0 && (
        <Text size="small" greyed className={s.help}>
          No release or concert alerts, and never recommended.
        </Text>
      )}
      {data?.map((a) => (
        <SettingLine
          key={a.artistId}
          left={
            a.inLibrary === false ? (
              <a
                href={spotifyArtistUrl(a.artistId)}
                target="_blank"
                rel="noreferrer">
                {a.artistName}
              </a>
            ) : (
              <ArtistLink id={a.artistId} name={a.artistName} />
            )
          }
          right={
            <Button
              size="small"
              disabled={busy}
              aria-label={`Stop ignoring ${a.artistName}`}
              onClick={() => void retrack(a.artistId)}>
              Stop ignoring
            </Button>
          }
        />
      ))}
    </TitleCard>
  );
}
