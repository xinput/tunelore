import { Grid } from "@mui/material";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";

import { selectUser } from "../../services/redux/modules/user/selector";
import { tuneloreApi } from "../api";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import { eventDate, selectUpcoming } from "./upcoming";

import s from "./UpcomingConcertsCard.module.css";

const month = new Intl.DateTimeFormat(undefined, { month: "short" });
const day = new Intl.DateTimeFormat(undefined, { day: "2-digit" });

function Upcoming() {
  const { data } = useTuneloreFeed(tuneloreApi.events);
  const upcoming = data ? selectUpcoming(data, new Date()) : [];
  if (upcoming.length === 0) return null;

  return (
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
            const date = eventDate(e.datetime) ?? new Date(e.datetime);
            return (
              <li key={e.id} className={s.row}>
                <div className={s.date}>
                  <span className={s.month}>{month.format(date)}</span>
                  <span className={s.day}>{day.format(date)}</span>
                </div>
                <div className={s.texts}>
                  <div className={s.artist}>
                    {e.isFestival && e.festivalName
                      ? e.festivalName
                      : e.artistName}
                  </div>
                  <div className={s.venue}>
                    {[e.venueName, e.venueCity].filter(Boolean).join(" · ")}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </Grid>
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
