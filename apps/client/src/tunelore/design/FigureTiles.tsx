import clsx from "clsx";
import type { ReactNode } from "react";

import s from "./FigureTiles.module.css";

export interface Figure {
  label: string;
  value: ReactNode;
  /** Jumps to a section of the page, e.g. "#live". */
  href?: string;
  /** Gold, for the live concert figures. */
  live?: boolean;
}

/** A row of key figures under a page head. */
export default function FigureTiles({ figures }: { figures: Figure[] }) {
  return (
    <div className={s.grid}>
      {figures.map((f) => {
        const body = (
          <>
            <span className={s.label}>{f.label}</span>
            <span className={s.value}>{f.value}</span>
          </>
        );
        return f.href ? (
          <a
            key={f.label}
            href={f.href}
            className={clsx(s.tile, f.live && s.live)}>
            {body}
          </a>
        ) : (
          <div key={f.label} className={clsx(s.tile, f.live && s.live)}>
            {body}
          </div>
        );
      })}
    </div>
  );
}
