import { isAxiosError } from "axios";
import { useEffect, useState } from "react";

import { tuneloreApi } from "../api";
import { badgeLabel, countRecentReleases } from "./nav";

/**
 * Badge for the Releases nav item: releases from the last 7 days. Fetched once
 * per mount; Layout stays mounted across routes, so once per app load.
 * Guests and failed requests get no badge.
 */
export function useReleaseBadge(isGuest: boolean): string | null {
  const [label, setLabel] = useState<string | null>(null);

  useEffect(() => {
    if (isGuest) return;
    let cancelled = false;
    tuneloreApi
      .releases()
      .then(({ data }) => {
        if (!cancelled)
          setLabel(badgeLabel(countRecentReleases(data, new Date())));
      })
      .catch((e) => {
        if (!(isAxiosError(e) && e.response?.status === 401)) console.error(e);
      });
    return () => {
      cancelled = true;
    };
  }, [isGuest]);

  return isGuest ? null : label;
}
