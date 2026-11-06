import clsx from "clsx";
import { Link, useLocation } from "react-router-dom";

import s from "./index.module.css";

export interface ButtonsHeaderItem {
  label: string;
  url: string;
}

interface ButtonsHeaderProps {
  items: ButtonsHeaderItem[];
}

/** Section pills (Tunelore: same look as the period and sort pills). */
export default function ButtonsHeader({ items }: ButtonsHeaderProps) {
  const location = useLocation();
  const current = Math.max(
    0,
    items.findIndex((item) => location.pathname.startsWith(item.url)),
  );

  return (
    <nav aria-label="Sections" className={s.pills}>
      {items.map((item, k) => (
        <Link
          key={item.url}
          to={item.url}
          aria-current={k === current ? "page" : undefined}
          className={clsx(s.pill, k === current && s.active)}>
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
