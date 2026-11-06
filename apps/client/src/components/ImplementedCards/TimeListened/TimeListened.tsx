import { useSelector } from "react-redux";

import { api } from "../../../services/apis/api";
import { useAPI } from "../../../services/hooks/hooks";
import { selectRawIntervalDetail } from "../../../services/redux/modules/user/selector";
import {
  getLastPeriod,
  getPercentMore,
  msToMinutes,
} from "../../../services/stats";
import { Timesplit } from "../../../services/types";
import StatTile from "../../../tunelore/design/StatTile";
import { ImplementedCardProps } from "../types";

interface TimeListenedProps extends ImplementedCardProps {}

export default function TimeListened(_: TimeListenedProps) {
  const { interval, unit } = useSelector(selectRawIntervalDetail);
  const result = useAPI(
    api.timePer,
    interval.start,
    interval.end,
    Timesplit.all,
  );
  const lastPeriod = getLastPeriod(interval.start, interval.end);
  const resultOld = useAPI(
    api.timePer,
    lastPeriod.start,
    lastPeriod.end,
    Timesplit.all,
  );

  const ready = Boolean(result && resultOld);
  const count = result?.[0]?.count ?? 0;
  const oldCount = resultOld?.[0]?.count ?? 0;

  return (
    <StatTile
      label="Minutes"
      value={ready ? msToMinutes(count) : null}
      delta={ready ? getPercentMore(oldCount, count) : null}
      unit={unit}
    />
  );
}
