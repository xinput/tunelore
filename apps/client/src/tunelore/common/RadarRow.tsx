import clsx from "clsx";
import { ReactNode } from "react";

import Text from "../../components/Text";

import s from "./RadarRow.module.css";

interface RadarRowProps {
  media: ReactNode;
  title: ReactNode;
  titleAttr: string;
  lines: ReactNode[];
  actions?: ReactNode;
}

export default function RadarRow({
  media,
  title,
  titleAttr,
  lines,
  actions,
}: RadarRowProps) {
  return (
    <div className={s.root}>
      <div className={s.media}>{media}</div>
      <div className={s.texts}>
        <Text
          element="strong"
          size="normal"
          className={s.ellipsis}
          title={titleAttr}>
          {title}
        </Text>
        {lines.map((line, index) => (
          <Text key={index} size="normal" className={clsx(s.ellipsis, s.line)}>
            {line}
          </Text>
        ))}
      </div>
      {actions && <div className={s.actions}>{actions}</div>}
    </div>
  );
}
