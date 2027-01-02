import { useSelector } from "react-redux";

import Header from "../../components/Header";
import Loader from "../../components/Loader";
import { PendingLoad } from "../../components/LoadError";
import Text from "../../components/Text";
import { api } from "../../services/apis/api";
import { useAPI } from "../../services/hooks/hooks";
import { selectRawIntervalDetail } from "../../services/redux/modules/user/selector";
import LongestSession from "./LongestSession/LongestSession";

import s from "./index.module.css";

export default function LongestSessions() {
  const { interval } = useSelector(selectRawIntervalDetail);
  const result = useAPI(api.getLongestSessions, interval.start, interval.end);

  const validResults = result?.filter(
    (res) => res.distanceToLast.distance.length >= 1,
  );

  const hasValidSessions = validResults && validResults.length > 0;

  return (
    <div>
      <Header
        title="Longest sessions"
        subtitle="Your 5 longest stretches of nonstop listening"
      />
      <div className={s.content}>
        {!result && (
          <PendingLoad>
            <Loader
              className={s.loader}
              text="Loading your longest sessions, this can take a bit of time"
            />
          </PendingLoad>
        )}
        {result && !hasValidSessions && (
          <Text size="normal">No longest session</Text>
        )}
        {hasValidSessions && (
          <div>
            {validResults.map((r, i) => (
              <LongestSession
                key={r.distanceToLast.distance.map((e) => e.info._id).join(",")}
                rank={i + 1}
                tracks={r.distanceToLast.distance.map((e) => e.info)}
                fullTracks={r.full_tracks}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
