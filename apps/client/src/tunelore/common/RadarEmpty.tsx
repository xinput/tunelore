import { ReactNode } from "react";

import Text from "../../components/Text";
import Emblem from "../design/Emblem";

import s from "./RadarEmpty.module.css";

export default function RadarEmpty({
  text,
  action,
}: {
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className={s.root}>
      <Emblem size={64} className={s.image} />
      <Text size="normal">{text}</Text>
      {action}
    </div>
  );
}
