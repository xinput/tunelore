import clsx from "clsx";
import { NavLink } from "react-router-dom";

import { useSider } from "../../components/Layout/useSider";

import s from "./TopsTabs.module.css";

const TABS = [
  { label: "Songs", to: "/top/songs" },
  { label: "Artists", to: "/top/artists" },
  { label: "Albums", to: "/top/albums" },
];

/** Mobile switcher between the three Tops pages (one Tops tab in the bottom bar). */
export default function TopsTabs() {
  const { siderIsDrawer } = useSider();
  if (!siderIsDrawer) return null;
  return (
    <nav aria-label="Tops" className={s.root}>
      {TABS.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          className={({ isActive }) => clsx(s.tab, { [s.active]: isActive })}>
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
