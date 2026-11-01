import clsx from "clsx";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import s from "./MediaRow.module.css";

interface MediaRowProps {
  to: string;
  image: string | null;
  /** Artists are round, songs and albums square. */
  round?: boolean;
  rank?: number;
  /** Small caps line above the title, e.g. "TOP ARTIST". */
  kicker?: string;
  title: string;
  sub?: ReactNode;
  /** Figure on the right, e.g. plays; `rightSub` goes under it. */
  right?: ReactNode;
  rightSub?: ReactNode;
}

/** A song, artist or album in a list: rank, cover, title, figure. */
export default function MediaRow({
  to,
  image,
  round,
  rank,
  kicker,
  title,
  sub,
  right,
  rightSub,
}: MediaRowProps) {
  return (
    <Link to={to} className={s.row}>
      {rank !== undefined && (
        <span className={clsx(s.rank, rank <= 3 && s.podium)}>{rank}</span>
      )}
      <img
        className={clsx(s.cover, round && s.round)}
        src={image ?? "/no_data.png"}
        alt=""
        loading="lazy"
      />
      <span className={s.texts}>
        {kicker && <span className={s.kicker}>{kicker}</span>}
        <span className={s.title} title={title}>
          {title}
        </span>
        {sub && <span className={s.sub}>{sub}</span>}
      </span>
      {right !== undefined && (
        <span className={s.right}>
          <span className={s.figure}>{right}</span>
          {rightSub && <span className={s.rightSub}>{rightSub}</span>}
        </span>
      )}
    </Link>
  );
}
