import { CheckRounded } from "@mui/icons-material";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { DateFormatter } from "../../services/date";
import { dateTile } from "./listing";

import s from "./index.module.css";

interface ListRowProps {
  /** Start date or date-time; the date block shows it. */
  date: string;
  past?: boolean;
  title: string;
  lines: (string | null)[];
  /** A warning line, e.g. "Off Eventim". */
  note?: string | null;
  extra?: ReactNode;
  posterSrc: string | null;
  going?: boolean;
  festival?: boolean;
  /** A link to a page, or a button that opens something on this one. */
  to?: string;
  onClick?: () => void;
}

/** A concert in a list: date block, title and details, poster. */
export default function ListRow({
  date,
  past,
  title,
  lines,
  note,
  extra,
  posterSrc,
  going,
  festival,
  to,
  onClick,
}: ListRowProps) {
  const tile = dateTile(date, DateFormatter.locale());
  const body = (
    <>
      <span className={past ? s.tilePast : s.tile} aria-hidden>
        <span className={s.tileWeekday}>{tile.weekday}</span>
        <span className={s.tileDay}>{tile.day}</span>
        <span className={s.tileMonth}>{tile.month}</span>
      </span>
      <span className={s.rowTexts}>
        <span className={s.rowTitle} title={title}>
          {title}
        </span>
        {lines
          .filter((l): l is string => Boolean(l))
          .map((l) => (
            <span key={l} className={s.rowLine} title={l}>
              {l}
            </span>
          ))}
        {note && (
          <span className={s.rowNote}>
            <i aria-hidden />
            {note}
          </span>
        )}
        {extra}
      </span>
      <span className={s.rowPoster}>
        {posterSrc ? (
          <img src={posterSrc} alt="" loading="lazy" />
        ) : (
          <span className={s.rowPosterEmpty} />
        )}
        {festival && <span className={s.rowFestival}>Festival</span>}
        {going && (
          <span className={s.rowGoing} title="Going">
            <CheckRounded />
            <span className={s.visuallyHidden}>Going</span>
          </span>
        )}
      </span>
    </>
  );
  return to ? (
    <Link to={to} className={s.listRow}>
      {body}
    </Link>
  ) : (
    <button type="button" className={s.listRow} onClick={onClick}>
      {body}
    </button>
  );
}
