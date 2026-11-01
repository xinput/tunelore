import { Skeleton } from "@mui/material";
import clsx from "clsx";
import type { ReactNode } from "react";

import s from "./StatTile.module.css";

interface StatTileProps {
  label: string;
  /** Null while loading. */
  value: ReactNode | null;
  /** Percent change against the previous period, null while loading. */
  delta: number | null;
  /** "7 days", "month": the period the delta compares with. */
  unit: string;
  sub?: string;
}

/** A compact figure with its change against the previous period. */
export default function StatTile({
  label,
  value,
  delta,
  unit,
  sub,
}: StatTileProps) {
  const compare =
    delta === null
      ? undefined
      : `${Math.abs(delta)}% ${delta < 0 ? "less" : "more"} than the previous ${unit}`;
  return (
    <div className={s.tile}>
      <span className={s.label}>{label}</span>
      <span className={s.value}>
        {value === null ? <Skeleton width={56} /> : value}
      </span>
      {sub && <span className={s.sub}>{sub}</span>}
      {delta !== null && (
        <span
          className={clsx(s.delta, delta < 0 && s.down)}
          title={compare}
          aria-label={compare}>
          {delta < 0 ? "−" : "+"}
          {Math.abs(delta)}%
        </span>
      )}
    </div>
  );
}
