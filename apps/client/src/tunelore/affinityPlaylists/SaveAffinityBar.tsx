import { Button } from "@mui/material";
import { useEffect, useState } from "react";

import AddToPlaylist from "../../components/AddToPlaylist";
import Text from "../../components/Text";
import { DateFormatter } from "../../services/date";
import { alertMessage } from "../../services/redux/modules/message/reducer";
import type { PlaylistContext } from "../../services/redux/modules/playlist/types";
import { useAppDispatch } from "../../services/redux/tools";
import {
  affinityErrorMessage,
  findStored,
  playlistNamePreview,
} from "../affinity";
import { tuneloreApi } from "../api";
import type { AffinityIntervalBody, AffinityPlaylist } from "../types";
import { spotifyPlaylistUrl } from "../weekly";

import s from "./index.module.css";

interface SaveAffinityBarProps {
  ownerId: string;
  ownerName: string;
  /** Selected users without the owner. */
  others: { id: string; username: string }[];
  mode: AffinityPlaylist["mode"];
  interval: AffinityIntervalBody;
  nb: number;
  /** Context of the upstream "Add to playlist" dialog. */
  context: PlaylistContext;
}

/** Save or update the stored Tunelore playlist of the Affinity result. */
export default function SaveAffinityBar({
  ownerId,
  ownerName,
  others,
  mode,
  interval,
  nb,
  context,
}: SaveAffinityBarProps) {
  const dispatch = useAppDispatch();
  const [stored, setStored] = useState<AffinityPlaylist | undefined>();
  const [busy, setBusy] = useState(false);
  const otherIds = others.map((o) => o.id);
  const idsKey = otherIds.join(",");

  useEffect(() => {
    const ids = idsKey ? idsKey.split(",") : [];
    tuneloreApi
      .affinityPlaylists()
      .then(({ data }) => setStored(findStored(data, ownerId, ids)))
      .catch(console.error);
  }, [ownerId, idsKey]);

  const save = async () => {
    setBusy(true);
    try {
      const { data } = await tuneloreApi.saveAffinityPlaylist({
        userIds: otherIds,
        interval,
        mode,
        nb,
      });
      setStored(data);
      dispatch(
        alertMessage({
          level: "success",
          message: `Playlist updated · ${data.lastTrackCount} tracks`,
        }),
      );
    } catch (e) {
      console.error(e);
      dispatch(
        alertMessage({ level: "error", message: affinityErrorMessage(e) }),
      );
    } finally {
      setBusy(false);
    }
  };

  const name =
    stored?.name ||
    playlistNamePreview(
      ownerName,
      others.map((o) => o.username),
    );
  const lastBuilt = stored?.lastBuiltAt ? new Date(stored.lastBuiltAt) : null;

  return (
    <div className={s.bar}>
      <div className={s.actions}>
        <Button variant="contained" disabled={busy} onClick={() => void save()}>
          {stored ? `Update "${name}"` : "Save as Tunelore playlist"}
        </Button>
        {stored?.playlistId && (
          <Button
            href={spotifyPlaylistUrl(stored.playlistId)}
            target="_blank"
            rel="noreferrer">
            Open in Spotify
          </Button>
        )}
        <AddToPlaylist context={context} />
      </div>
      <Text size="small" greyed>
        {lastBuilt
          ? `Updated ${DateFormatter.toWeekdayDayMonthTime(lastBuilt, false)}`
          : `${name} · private`}
      </Text>
      {interval.type === "custom" && (
        <Text size="small" greyed>
          Custom dates stay fixed on update.
        </Text>
      )}
    </div>
  );
}
