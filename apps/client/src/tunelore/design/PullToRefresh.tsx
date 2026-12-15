import { Refresh } from "@mui/icons-material";
import { useEffect, useRef, useState } from "react";

import {
  canStartPull,
  isStandalone,
  PULL_THRESHOLD,
  pullOffset,
} from "./pullGesture";

import s from "./PullToRefresh.module.css";

const OPEN_MODAL =
  ".MuiDialog-root:not(.MuiModal-hidden), .MuiModal-root:not(.MuiModal-hidden)";

/**
 * A full reload would throw away an open dialog or a field being typed in,
 * so no pull starts then.
 */
export function editingInProgress(
  doc: Pick<Document, "querySelector" | "activeElement"> = document,
): boolean {
  if (doc.querySelector(OPEN_MODAL)) return true;
  const el = doc.activeElement as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT" ||
    el.isContentEditable === true
  );
}

/** Pull down at the top of any page to reload the app (installed web apps have no native one). */
export default function PullToRefresh() {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const pullRef = useRef(0);

  useEffect(() => {
    if (!isStandalone()) return undefined;
    const update = (v: number) => {
      pullRef.current = v;
      setPull(v);
    };
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      start.current =
        e.touches.length === 1 &&
        t &&
        canStartPull(e.target) &&
        !editingInProgress()
          ? { x: t.clientX, y: t.clientY }
          : null;
    };
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!start.current || !t) return;
      const dx = t.clientX - start.current.x;
      const dy = t.clientY - start.current.y;
      // Horizontal swipes and scrolling down are not pulls
      if (window.scrollY > 0 || Math.abs(dx) > Math.abs(dy)) {
        start.current = null;
        update(0);
        return;
      }
      update(pullOffset(dy));
    };
    const onEnd = () => {
      if (!start.current) return;
      start.current = null;
      if (pullRef.current >= PULL_THRESHOLD && !editingInProgress()) {
        setRefreshing(true);
        window.location.reload();
      } else {
        update(0);
      }
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  if (pull === 0 && !refreshing) return null;
  const ready = refreshing || pull >= PULL_THRESHOLD;
  return (
    <div
      className={s.indicator}
      style={{
        transform: `translate(-50%, ${refreshing ? PULL_THRESHOLD : pull}px)`,
        opacity: refreshing ? 1 : Math.min(pull / PULL_THRESHOLD, 1),
      }}
      role="status"
      aria-label={refreshing ? "Refreshing" : "Pull to refresh"}>
      <Refresh
        className={refreshing ? s.spin : undefined}
        style={{
          transform: refreshing ? undefined : `rotate(${pull * 3}deg)`,
          color: ready ? "var(--tl-teal)" : undefined,
        }}
      />
    </div>
  );
}
