import { ReactNode } from "react";

import Text from "../../components/Text";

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
      <img src="/no_data_faded.png" alt="" className={s.image} />
      <Text size="normal">{text}</Text>
      {action}
    </div>
  );
}
