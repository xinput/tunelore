import { useMediaQuery } from "@mui/material";
import { ReactNode } from "react";

import Header from "../../components/Header";
import TitleCard from "../../components/TitleCard";

import s from "./RadarPage.module.css";

interface RadarPageProps {
  title: string;
  subtitle: string;
  /** Left out when the content names itself (e.g. with tabs). */
  cardTitle?: string;
  right?: ReactNode;
  children: ReactNode;
}

export default function RadarPage({
  title,
  subtitle,
  cardTitle,
  right,
  children,
}: RadarPageProps) {
  // Phones: the title row cannot fit the toolbar, so it moves above the list
  const stacked = useMediaQuery("(max-width: 600px)");

  return (
    <div>
      <Header title={title} subtitle={subtitle} hideInterval />
      <div className={s.content}>
        <TitleCard
          noBorder
          className={!cardTitle && (stacked || !right) ? s.untitled : undefined}
          title={cardTitle ?? ""}
          right={stacked ? undefined : right}>
          {stacked && right && <div className={s.toolbar}>{right}</div>}
          {children}
        </TitleCard>
      </div>
    </div>
  );
}
