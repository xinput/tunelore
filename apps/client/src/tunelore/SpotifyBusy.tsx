import { useSearchParams } from "react-router-dom";

import Text from "../components/Text";
import { DateFormatter } from "../services/date";

import s from "../scenes/Error/index.module.css";

/** Login landed on a Spotify 429: the app's daily quota is used up. */
export default function SpotifyBusy() {
  const [params] = useSearchParams();
  const until = new Date(params.get("until") ?? "");
  const when = Number.isNaN(until.getTime())
    ? "later"
    : `after ${DateFormatter.toWeekdayDayMonthTime(until)}`;
  return (
    <div className={s.root}>
      <Text element="h1" size="pagetitle">
        Spotify is limiting Tunelore
      </Text>
      <Text className={s.explain} size="normal">
        Spotify is not answering this app right now, so the login could not
        finish. Please try again {when}.
      </Text>
    </div>
  );
}
