import { ReactNode } from "react";

import Header from "../../components/Header";
import TitleCard from "../../components/TitleCard";

import s from "./RadarPage.module.css";

interface RadarPageProps {
  title: string;
  subtitle: string;
  cardTitle: string;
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
  return (
    <div>
      <Header title={title} subtitle={subtitle} hideInterval />
      <div className={s.content}>
        <TitleCard noBorder title={cardTitle} right={right}>
          {children}
        </TitleCard>
      </div>
    </div>
  );
}
