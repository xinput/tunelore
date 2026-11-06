import clsx from "clsx";
import { useContext } from "react";
import { Link } from "react-router-dom";

import { User } from "../../../../services/redux/modules/user/types";
import { LayoutContext } from "../../LayoutContext";
import { SiderCategory as SiderCategoryType } from "../types";

import s from "./index.module.css";

interface SiderCategoryProps {
  category: SiderCategoryType;
  pathname: string;
  user: User;
  /** Badge text per link path, e.g. { "/releases": "5" }. */
  badges?: Record<string, string | null>;
}

export default function SiderCategory({
  category,
  pathname,
  user,
  badges,
}: SiderCategoryProps) {
  const layoutContext = useContext(LayoutContext);

  const links = category.items.filter(
    (item) =>
      item.section !== "account" &&
      (!item.restrict || (item.restrict === "guest" && !user.isGuest)),
  );

  if (links.length === 0) {
    return null;
  }

  return (
    <div className={s.category}>
      <div className={s.categoryname}>{category.label}</div>
      {links.map((link) => {
        const active = pathname === link.link;
        const badge = badges?.[link.link];
        return (
          <Link
            to={link.link}
            className={clsx(s.link, { [s.active]: active })}
            aria-current={active ? "page" : undefined}
            key={link.label}
            onClick={layoutContext.closeDrawer}>
            <span className={s.icon}>{active ? link.iconOn : link.icon}</span>
            <span className={s.label}>{link.label}</span>
            {badge && <span className={s.badge}>{badge}</span>}
          </Link>
        );
      })}
    </div>
  );
}
