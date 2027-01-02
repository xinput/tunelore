import { Button, Grid } from "@mui/material";
import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";

import { selectUser } from "../../services/redux/modules/user/selector";
import { tuneloreApi } from "../api";
import { isWrappedSeason } from "./wrapped";

import s from "./index.module.css";

function Card() {
  const [current, setCurrent] = useState<number | null>(null);

  useEffect(() => {
    tuneloreApi
      .wrappedYears()
      .then(({ data }) =>
        setCurrent(data.years.includes(data.current) ? data.current : null),
      )
      .catch(console.error);
  }, []);

  if (current === null) return null;
  const ready = new Date().getMonth() === 11;

  return (
    <Grid size={12}>
      <section className={s.card} aria-labelledby="tl-wrapped-title">
        <div>
          <p className={s.cardKicker}>WRAPPED</p>
          <h2 id="tl-wrapped-title" className={s.cardTitle}>
            {ready
              ? `Your ${current} Wrapped is ready`
              : `Your ${current} so far`}
          </h2>
        </div>
        <Button variant="contained" component={Link} to="/wrapped">
          Open
        </Button>
      </section>
    </Grid>
  );
}

/**
 * Home row linking to the current year's Wrapped; only from late November to
 * the end of the year, and nothing for guests or without plays.
 */
export default function WrappedHomeCard() {
  const user = useSelector(selectUser);
  if (!user || user.isGuest) return null;
  if (!isWrappedSeason(new Date())) return null;
  return <Card />;
}
