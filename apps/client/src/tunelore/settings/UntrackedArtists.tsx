import { Button } from "@mui/material";
import { useState } from "react";

import Text from "../../components/Text";
import TitleCard from "../../components/TitleCard";
import SettingLine from "../../scenes/Settings/SettingLine";
import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { tuneloreApi } from "../api";
import ArtistLink from "../common/ArtistLink";
import { useTuneloreFeed } from "../common/useTuneloreFeed";

import s from "./index.module.css";

/** Artists excluded from release and concert tracking, with a way to track them again. */
export default function UntrackedArtists() {
  const dispatch = useAppDispatch();
  const { data, error, mutate } = useTuneloreFeed(tuneloreApi.untrackedArtists);
  const [busy, setBusy] = useState(false);

  const retrack = async (artistId: string) => {
    setBusy(true);
    try {
      await tuneloreApi.retrackArtist(artistId);
      mutate((list) => list.filter((a) => a.artistId !== artistId));
    } catch {
      dispatch(
        alertMessage({ level: "error", message: "Could not track artist" }),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <TitleCard title="Untracked artists">
      {error && <Text size="normal">Could not load untracked artists.</Text>}
      {data && data.length === 0 && (
        <Text size="normal" greyed>
          No untracked artists. Use "Do not track" in an artist's menu to stop
          release and concert tracking but keep the stats.
        </Text>
      )}
      {data && data.length > 0 && (
        <Text size="small" greyed className={s.help}>
          Tracking starts again from the next release sync.
        </Text>
      )}
      {data?.map((a) => (
        <SettingLine
          key={a.artistId}
          left={<ArtistLink id={a.artistId} name={a.artistName} />}
          right={
            <Button
              size="small"
              disabled={busy}
              aria-label={`Track ${a.artistName} again`}
              onClick={() => void retrack(a.artistId)}>
              Track again
            </Button>
          }
        />
      ))}
    </TitleCard>
  );
}
