import React, { ReactNode } from "react";
import { useSelector } from "react-redux";

import { IntervalDetail } from "../../services/intervals";
import { setDataInterval } from "../../services/redux/modules/user/reducer";
import { selectIntervalDetail } from "../../services/redux/modules/user/selector";
import { intervalDetailToRedux } from "../../services/redux/modules/user/utils";
import { useAppDispatch } from "../../services/redux/tools";
import { usePageTitle } from "../../tunelore/design/usePageTitle";
import { presetLabel } from "../../tunelore/presetRanges";
import { IntervalSelector } from "../IntervalSelector";
import { useSider } from "../Layout/useSider";

import s from "./index.module.css";

interface HeaderProps {
  left?: React.ReactNode;
  right?: React.ReactNode;
  title: React.ReactNode;
  tinyTitle?: string;
  /** Name of the browser tab; needed when `title` is not the page's name. */
  pageTitle?: string;
  subtitle: ReactNode;
  hideInterval?: boolean;
}

export default function Header({
  left,
  right,
  title,
  tinyTitle,
  pageTitle,
  subtitle,
  hideInterval,
}: HeaderProps) {
  usePageTitle(pageTitle ?? (typeof title === "string" ? title : undefined));
  const dispatch = useAppDispatch();
  const { siderIsDrawer } = useSider();
  const intervalDetail = useSelector(selectIntervalDetail);

  const changeInterval = (newInterval: IntervalDetail) => {
    dispatch(setDataInterval(intervalDetailToRedux(newInterval)));
  };

  const overline =
    intervalDetail.type === "custom"
      ? "Custom range"
      : presetLabel(intervalDetail.name);

  return (
    <div className={s.root}>
      <div className={s.left}>
        {left}
        <div className={s.texts}>
          {!hideInterval && <div className={s.overline}>{overline}</div>}
          <h1 className={s.title}>
            {siderIsDrawer && tinyTitle ? tinyTitle : title}
          </h1>
          {!siderIsDrawer && <div className={s.subtitle}>{subtitle}</div>}
        </div>
      </div>
      <div className={s.right}>
        {right}
        {!hideInterval && (
          <IntervalSelector value={intervalDetail} onChange={changeInterval} />
        )}
      </div>
    </div>
  );
}
