import { Grid } from "@mui/material";
import { useSelector } from "react-redux";

import Header from "../../components/Header";
import History from "../../components/History";
import ArtistsListened from "../../components/ImplementedCards/ArtistsListened";
import SongsListened from "../../components/ImplementedCards/SongsListened";
import TimeListened from "../../components/ImplementedCards/TimeListened";
import ListeningRepartition from "../../components/ImplementedCharts/ListeningRepartition";
import TimeListenedPer from "../../components/ImplementedCharts/TimeListenedPer";
import { selectUser } from "../../services/redux/modules/user/selector";
import {
  HomeHighlights,
  HomeTopSongs,
} from "../../tunelore/design/HomeHighlights";
import UpcomingConcertsCard from "../../tunelore/design/UpcomingConcertsCard";
import WrappedHomeCard from "../../tunelore/wrapped/WrappedHomeCard";

import s from "./index.module.css";

export default function Home() {
  const user = useSelector(selectUser);

  if (!user) {
    return null;
  }

  return (
    <div>
      <Header
        title={`Welcome, ${user.username}`}
        tinyTitle="Welcome"
        pageTitle="Home"
        subtitle="Your listening in the selected period"
      />
      <div className={s.content}>
        <Grid
          container
          spacing={{ xs: 1, md: 2 }}
          sx={{ alignItems: "stretch" }}>
          <Grid size={{ xs: 4 }}>
            <SongsListened />
          </Grid>
          <Grid size={{ xs: 4 }}>
            <TimeListened />
          </Grid>
          <Grid size={{ xs: 4 }}>
            <ArtistsListened />
          </Grid>
          <Grid size={{ xs: 12, lg: 8 }}>
            <TimeListenedPer className={s.timelisten} />
          </Grid>
          <Grid size={{ xs: 12, lg: 4 }}>
            <HomeHighlights />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <HomeTopSongs />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <ListeningRepartition className={s.timelisten} />
          </Grid>
          <WrappedHomeCard />
          <UpcomingConcertsCard />
          <Grid size={{ xs: 12, md: 12, lg: 12 }}>
            <History />
          </Grid>
        </Grid>
      </div>
    </div>
  );
}
