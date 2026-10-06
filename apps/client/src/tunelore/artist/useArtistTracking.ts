import { useState } from "react";
import { useSelector } from "react-redux";

import { alertMessage } from "../../services/redux/modules/message/reducer";
import { selectIsPublic } from "../../services/redux/modules/user/selector";
import { useAppDispatch } from "../../services/redux/tools";
import { tuneloreApi } from "../api";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import type { UntrackedArtist } from "../types";

/**
 * Release and concert tracking state of one artist. `untracked` is null while
 * loading, on error and for guests on share links.
 */
export function useArtistTracking(artistId: string, artistName: string) {
  const dispatch = useAppDispatch();
  const isPublic = useSelector(selectIsPublic);
  const { data, mutate } = useTuneloreFeed(
    () =>
      isPublic
        ? Promise.resolve({ data: [] as UntrackedArtist[] })
        : tuneloreApi.untrackedArtists(),
    [isPublic],
  );
  const [busy, setBusy] = useState(false);
  const untracked =
    data && !isPublic ? data.some((a) => a.artistId === artistId) : null;

  const toggle = async () => {
    if (untracked === null) return;
    setBusy(true);
    try {
      if (untracked) {
        await tuneloreApi.retrackArtist(artistId);
        mutate((list) => list.filter((a) => a.artistId !== artistId));
      } else {
        await tuneloreApi.untrackArtist(artistId, artistName);
        mutate((list) => [
          ...list,
          { artistId, artistName, at: new Date().toISOString() },
        ]);
      }
      dispatch(
        alertMessage({
          level: "info",
          message: untracked
            ? `No longer ignoring ${artistName}. Tracking starts from the next release sync.`
            : `Ignoring ${artistName}: no release or concert alerts, never recommended. Undo in Settings → Radar.`,
        }),
      );
    } catch {
      dispatch(
        alertMessage({
          level: "error",
          message: "Could not change tracking for this artist",
        }),
      );
    } finally {
      setBusy(false);
    }
  };

  return { untracked, busy, toggle };
}
