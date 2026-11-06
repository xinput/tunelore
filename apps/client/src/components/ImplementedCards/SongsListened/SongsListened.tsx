import { useSelector } from "react-redux";

import { api } from "../../../services/apis/api";
import { useAPI } from "../../../services/hooks/hooks";
import { selectRawIntervalDetail } from "../../../services/redux/modules/user/selector";
import { getLastPeriod, getPercentMore } from "../../../services/stats";
import { Timesplit } from "../../../services/types";
import StatTile from "../../../tunelore/design/StatTile";
import { ImplementedCardProps } from "../types";

interface SongsListenedProps extends ImplementedCardProps {}

export default function SongsListened(_: SongsListenedProps) {
  const { interval, unit } = useSelector(selectRawIntervalDetail);
  const result = useAPI(
    api.songsPer,
    interval.start,
    interval.end,
    Timesplit.all,
  );
  const lastPeriod = getLastPeriod(interval.start, interval.end);
  const resultOld = useAPI(
    api.songsPer,
    lastPeriod.start,
    lastPeriod.end,
    Timesplit.all,
  );

  const ready = Boolean(result && resultOld);
  const count = result?.[0]?.count ?? 0;
  const oldCount = resultOld?.[0]?.count ?? 0;
  const different = result?.[0]?.differents ?? 0;

  return (
    <StatTile
      label="Songs"
      value={ready ? count : null}
      delta={ready ? getPercentMore(oldCount, count) : null}
      unit={unit}
      sub={ready ? `${different} different` : undefined}
    />
  );
}
