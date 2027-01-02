import { useEffect, useState } from "react";

import Text from "../../components/Text";
import { tuneloreApi } from "../api";

const REFRESH_MS = 60_000;

/**
 * Imported plays whose track info Spotify has not given yet. They are filled in
 * a little every hour, so a large history shows up over days.
 */
export default function PendingPlays() {
  const [plays, setPlays] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        setPlays((await tuneloreApi.pendingImportPlays()).data.plays);
      } catch {
        // Not shown on errors.
      }
      if (cancelled) return;
      timer = setTimeout(load, REFRESH_MS);
    };
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  if (plays === 0) return null;
  return (
    <Text size="normal">
      {plays.toLocaleString()} imported plays are waiting for track info from
      Spotify. Spotify limits how many tracks Tunelore may look up per day, so
      they are added a little every hour.
    </Text>
  );
}
