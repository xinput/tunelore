import { MoreHoriz } from "@mui/icons-material";
import clsx from "clsx";
import { NavLink, useLocation } from "react-router-dom";

import type { SiderLink } from "../../components/Layout/Sider/types";

import s from "./BottomNav.module.css";

interface BottomNavProps {
  tabs: SiderLink[];
  badge: string | null;
  onMore: () => void;
  moreOpen: boolean;
}

function isActive(link: string, pathname: string): boolean {
  if (link === "/") return pathname === "/";
  if (link.startsWith("/top/")) return pathname.startsWith("/top/");
  return pathname === link || pathname.startsWith(`${link}/`);
}

/** Fixed mobile tab bar: the main pages plus a More button. */
export default function BottomNav({
  tabs,
  badge,
  onMore,
  moreOpen,
}: BottomNavProps) {
  const { pathname } = useLocation();
  return (
    <nav aria-label="Main" className={s.root}>
      {tabs.map((tab) => {
        const active = !moreOpen && isActive(tab.link, pathname);
        return (
          <NavLink
            key={tab.link}
            to={tab.link}
            className={clsx(s.tab, { [s.active]: active })}
            aria-current={active ? "page" : undefined}>
            <span className={s.icon}>
              {active ? tab.iconOn : tab.icon}
              {tab.link === "/releases" && badge && (
                <span className={s.badge}>{badge}</span>
              )}
            </span>
            <span className={s.label}>{tab.mobileLabel ?? tab.label}</span>
          </NavLink>
        );
      })}
      <button
        type="button"
        className={clsx(s.tab, { [s.active]: moreOpen })}
        aria-haspopup="dialog"
        aria-expanded={moreOpen}
        onClick={onMore}>
        <span className={s.icon}>
          <MoreHoriz />
        </span>
        <span className={s.label}>More</span>
      </button>
    </nav>
  );
}
