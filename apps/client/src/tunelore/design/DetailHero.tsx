import clsx from "clsx";
import type { ReactNode } from "react";

import { usePageTitle } from "./usePageTitle";

import s from "./DetailHero.module.css";

interface DetailHeroProps {
  image: string | null;
  /** Artists are round on the desktop layout. */
  round?: boolean;
  chips?: ReactNode;
  title: string;
  lines?: ReactNode[];
  actions?: ReactNode;
}

/** The head of an artist, song or album page: big image, chips, title, actions. */
export default function DetailHero({
  image,
  round,
  chips,
  title,
  lines = [],
  actions,
}: DetailHeroProps) {
  usePageTitle(title);
  return (
    <section className={s.hero}>
      {image ? (
        <img className={clsx(s.image, round && s.round)} src={image} alt="" />
      ) : (
        <div className={clsx(s.image, s.empty)} />
      )}
      <div className={s.texts}>
        {chips && <div className={s.chips}>{chips}</div>}
        <h1 className={s.title}>{title}</h1>
        {lines.map((line, i) => (
          <div key={i} className={s.line}>
            {line}
          </div>
        ))}
        {actions && <div className={s.actions}>{actions}</div>}
      </div>
    </section>
  );
}

/** A small chip for the hero: teal for a highlight, outlined otherwise. */
export function HeroChip({
  children,
  accent,
}: {
  children: ReactNode;
  accent?: boolean;
}) {
  return <span className={accent ? s.chipAccent : s.chip}>{children}</span>;
}

/** Wraps a detail page: padding in place of the page Header. */
export function DetailPage({ children }: { children: ReactNode }) {
  return <div className={s.page}>{children}</div>;
}
