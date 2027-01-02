import { useEffect } from "react";

import { refreshIntervals } from "../services/redux/modules/user/reducer";
import { useAppDispatch } from "../services/redux/tools";
import { presetsAreOld } from "./presetRanges";

/**
 * "Today" and the rolling periods end when they were computed. An app left open
 * computes them again when it is looked at later.
 */
export function useFreshPresets() {
  const dispatch = useAppDispatch();

  useEffect(() => {
    let computedAt = new Date();
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const now = new Date();
      if (!presetsAreOld(computedAt, now)) return;
      computedAt = now;
      dispatch(refreshIntervals());
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [dispatch]);
}
