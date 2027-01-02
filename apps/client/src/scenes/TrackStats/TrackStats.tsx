import { IosShare } from "@mui/icons-material";
import { Button, CircularProgress, Grid } from "@mui/material";
import { Link } from "react-router-dom";

import TitleCard from "../../components/TitleCard";
import { api, TrackStatsResponse } from "../../services/apis/api";
import { DateFormatter } from "../../services/date";
import { useAPI, useIsGuest } from "../../services/hooks/hooks";
import { msToDuration } from "../../services/stats";
import { getAtLeastImage } from "../../services/tools";
import LiveCard, { useLive } from "../../tunelore/concerts/LiveCard";
import DetailHero, { DetailPage } from "../../tunelore/design/DetailHero";
import FigureTiles, { Figure } from "../../tunelore/design/FigureTiles";
import TopMonths from "../../tunelore/design/TopMonths";
import { useExternalLink } from "../../tunelore/links";
import { openShareSong } from "../../tunelore/shareSong/store";
import {
  AboutCard,
  CreditsCard,
  LyricsCard,
  useSongInfo,
} from "../../tunelore/songInfo/SongInfoCards";
import FirstAndLast from "./FirstAndLast";

import s from "./index.module.css";

interface TrackStatsProps {
  trackId: string;
  stats: TrackStatsResponse;
}

export default function TrackStats({ trackId, stats }: TrackStatsProps) {
  const rank = useAPI(api.getTrackRank, trackId);
  const live = useLive("track", trackId);
  const songInfo = useSongInfo(trackId);
  const isGuest = useIsGuest();
  const external = useExternalLink();

  if (!stats) {
    return <CircularProgress />;
  }

  const image = stats.album.images?.length
    ? getAtLeastImage(stats.album.images, 320)
    : null;
  const spotifyUrl = (stats.track.external_urls as { spotify?: string })
    ?.spotify;
  const year = stats.album.release_date?.slice(0, 4);
  const figures: Figure[] = [
    { label: "Plays", value: stats.total.count.toLocaleString() },
    { label: "Rank", value: rank ? `#${rank.index + 1}` : "–" },
  ];
  if (live && live.count > 0) {
    figures.push({
      label: "Heard live",
      value: `${live.count}×`,
      href: "#live",
      live: true,
    });
  }

  return (
    <DetailPage>
      <DetailHero
        image={image}
        title={stats.track.name}
        lines={[
          <Link to={`/artist/${stats.artist.id}`}>{stats.artist.name}</Link>,
          <>
            <Link to={`/album/${stats.album.id}`}>{stats.album.name}</Link>
            {[year, msToDuration(stats.track.duration_ms)]
              .filter(Boolean)
              .map((x) => ` · ${x}`)
              .join("")}
          </>,
        ]}
        actions={
          <>
            {spotifyUrl && (
              <Button variant="contained" {...external(spotifyUrl)}>
                Open in Spotify
              </Button>
            )}
            <Button
              variant="outlined"
              startIcon={<IosShare />}
              onClick={() =>
                openShareSong({
                  track: stats.track,
                  album: stats.album,
                  artists: [stats.artist],
                })
              }>
              Share
            </Button>
          </>
        }
      />
      <FigureTiles figures={figures} />
      <Grid container spacing={2} sx={{ alignItems: "flex-start" }}>
        <Grid container size={{ xs: 12, lg: 6 }} spacing={2}>
          {/* Empty cards render nothing; skip their grid cells too, or the spacing shows a gap */}
          {songInfo?.about && (
            <Grid size={{ xs: 12 }}>
              <AboutCard info={songInfo} />
            </Grid>
          )}
          {live && live.count > 0 && (
            <Grid size={{ xs: 12 }}>
              <LiveCard kind="track" data={live} />
            </Grid>
          )}
          <Grid size={{ xs: 12 }}>
            <TitleCard title="Your top months">
              <TopMonths periods={stats.bestPeriod} />
            </TitleCard>
          </Grid>
          <Grid size={{ xs: 12 }}>
            <FirstAndLast
              firstDate={new Date(stats.firstLast.first.played_at)}
              lastDate={new Date(stats.firstLast.last.played_at)}
            />
          </Grid>
          {Boolean(songInfo?.credits.length) && (
            <Grid size={{ xs: 12 }}>
              <CreditsCard info={songInfo} />
            </Grid>
          )}
        </Grid>
        <Grid container size={{ xs: 12, lg: 6 }} spacing={2}>
          {!isGuest && (
            <Grid size={{ xs: 12 }}>
              <LyricsCard trackId={trackId} />
            </Grid>
          )}
          <Grid size={{ xs: 12 }}>
            <TitleCard title="Recent plays">
              {stats.recentHistory.map((info) => (
                <div key={info._id} className={s.recentRow}>
                  {DateFormatter.toMinuteHourDayMonthYear(
                    new Date(info.played_at),
                  )}
                </div>
              ))}
            </TitleCard>
          </Grid>
        </Grid>
      </Grid>
    </DetailPage>
  );
}
