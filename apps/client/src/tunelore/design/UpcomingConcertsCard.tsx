import { Grid } from "@mui/material";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";

import { selectUser } from "../../services/redux/modules/user/selector";
import { concertsApi, tuneloreApi } from "../api";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import DidYouGoCard from "../concerts/DidYouGoCard";
import { isAwaitingAnswer } from "../concerts/status";
import { mergeUpcoming } from "./upcoming";

import s from "./UpcomingConcertsCard.module.css";

const month = new Intl.DateTimeFormat(undefined, { month: "short" });
const day = new Intl.DateTimeFormat(undefined, { day: "2-digit" });

function Upcoming() {
  const { data } = useTuneloreFeed(tuneloreApi.events);
  const { data: mine, reload } = useTuneloreFeed(concertsApi.mine);
  const now = new Date();
  const upcoming =
    data || mine ? mergeUpcoming(mine?.upcoming ?? [], data ?? [], now) : [];
  const toConfirm = (mine?.upcoming ?? [])
    .concat(mine?.past ?? [])
    .filter((i) => isAwaitingAnswer(i, now));
  if (upcoming.length === 0 && toConfirm.length === 0) return null;

  return (
    <>
      {toConfirm.length > 0 && (
        <Grid size={12}>
          <DidYouGoCard items={toConfirm} onAnswered={reload} />
        </Grid>
      )}
      {upcoming.length > 0 && (
        <Grid size={12}>
          <section className={s.root} aria-labelledby="tl-upcoming-title">
            <div className={s.head}>
              <h2 id="tl-upcoming-title" className={s.title}>
                Upcoming concerts
              </h2>
              <Link to="/concerts" className={s.all}>
                See all
              </Link>
            </div>
            <ul className={s.list}>
              {upcoming.map((e) => {
                const texts = (
                  <div className={s.texts}>
                    <div className={s.artist}>
                      {e.title}
                      {e.going && <span className={s.going}> · Going</span>}
                    </div>
                    <div className={s.venue}>{e.venue}</div>
                  </div>
                );
                return (
                  <li key={e.key} className={s.row}>
                    <div className={s.date}>
                      <span className={s.month}>{month.format(e.date)}</span>
                      <span className={s.day}>{day.format(e.date)}</span>
                    </div>
                    {e.href ? (
                      <Link to={e.href} className={s.link}>
                        {texts}
                      </Link>
                    ) : (
                      texts
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </Grid>
      )}
    </>
  );
}

/**
 * Home row: the next three concerts from the radar, as a full-width grid
 * item. Renders nothing (no empty grid cell) for guests and when empty.
 */
export default function UpcomingConcertsCard() {
  const user = useSelector(selectUser);
  if (!user || user.isGuest) return null;
  return <Upcoming />;
}
