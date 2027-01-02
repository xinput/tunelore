import type { ReactNode, Ref } from "react";
import { useEffect, useState } from "react";

import Wordmark from "../../design/Wordmark";
import { reducedMotion } from "../StoryPlayer";
import { countUpValue } from "../wrapped";

import s from "../index.module.css";

/** The 360×640 slide frame; the export renders exactly this node. */
export function Slide({
  children,
  ref,
  label,
}: {
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
  /** Accessible name of the slide. */
  label: string;
}) {
  return (
    <div ref={ref} className={s.slide} role="group" aria-label={label}>
      {children}
    </div>
  );
}

/**
 * A number counting up from 0 to `target` on mount. Shows the target at
 * once when `still` is set (share export) or reduced motion is on.
 */
export function useCountUp(target: number, still: boolean): number {
  const skip = still || reducedMotion();
  const [value, setValue] = useState(skip ? target : 0);
  useEffect(() => {
    if (skip) {
      setValue(target);
      return;
    }
    const t0 = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      setValue(countUpValue(target, now - t0));
      if (now - t0 < 1500) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, skip]);
  return skip ? target : value;
}

export function Brand({ year }: { year?: number }) {
  if (year === undefined) {
    return <Wordmark height={14} className={s.brand} />;
  }
  return (
    <div className={s.brandRow}>
      <Wordmark height={14} className={s.brand} />
      <div
        className={s.grad}
        style={{ font: "800 22px var(--tl-font-display)" }}>
        {year}
      </div>
    </div>
  );
}

/**
 * Album or artist image. Loaded with CORS so the export can draw it; a
 * missing or failing image shows the Tunelore gradient tile instead.
 */
export function ArtTile({
  url,
  width,
  height = width,
  radius = 8,
  round = false,
}: {
  url: string | null;
  width: number;
  height?: number;
  radius?: number;
  round?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <div
      className={s.tile}
      style={{ width, height, borderRadius: round ? width / 2 : radius }}>
      {url && !failed ? (
        <img
          src={url}
          alt=""
          crossOrigin="anonymous"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className={s.tileGlow} />
      )}
    </div>
  );
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** 1–12 to "Mar". */
export const monthShort = (m: number) => MONTHS[m - 1] ?? "";
/** 1–12 to "March". */
export const monthLong = (m: number) => MONTHS_LONG[m - 1] ?? "";

export const fmt = (n: number) => n.toLocaleString("en-GB");
export const pct = (share: number) => `${Math.round(share * 100)}%`;
