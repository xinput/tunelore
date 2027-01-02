import { CheckRounded, MusicNoteOutlined } from "@mui/icons-material";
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
  /** Label over the poster's bottom edge, e.g. "Festival", "EP". */
  badge?: string;
  /** Small "NEW" marker on the poster. */
  isNew?: boolean;
  /** Square covers (releases) instead of portrait posters. */
  square?: boolean;
  /** A page in the app, an outside link, or a button that opens something here. */
  to?: string;
  href?: { href: string; target?: string; rel?: string };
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
  badge,
  isNew,
  square,
  to,
  href,
  onClick,
}: ListRowProps) {
  const parsed = dateTile(date, DateFormatter.locale());
  // Year-only dates (some releases): a dash for the day, the year below.
  const tile = parsed.day
    ? parsed
    : { weekday: "", day: "–", month: date.slice(0, 4) };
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
      <span className={square ? `${s.rowPoster} ${s.rowSquare}` : s.rowPoster}>
        {posterSrc ? (
          <img src={posterSrc} alt="" loading="lazy" />
        ) : (
          <span className={s.rowPosterEmpty}>
            <MusicNoteOutlined aria-hidden />
          </span>
        )}
        {badge && <span className={s.rowFestival}>{badge}</span>}
        {isNew && <span className={s.rowNew}>New</span>}
        {going && (
          <span className={s.rowGoing} title="Going">
            <CheckRounded />
            <span className={s.visuallyHidden}>Going</span>
          </span>
        )}
      </span>
    </>
  );
  if (to) {
    return (
      <Link to={to} className={s.listRow}>
        {body}
      </Link>
    );
  }
  if (href) {
    return (
      <a {...href} className={s.listRow}>
        {body}
      </a>
    );
  }
  return (
    <button type="button" className={s.listRow} onClick={onClick}>
      {body}
    </button>
  );
}
