import { Button, CircularProgress, Grid } from "@mui/material";
import { useSelector } from "react-redux";

import InlineTrack from "../../components/InlineTrack";
import TitleCard from "../../components/TitleCard";
import { api, ArtistStatsResponse } from "../../services/apis/api";
import { DateFormatter } from "../../services/date";
import { useAPI } from "../../services/hooks/hooks";
import { selectBlacklistedArtist } from "../../services/redux/modules/user/selector";
import { getAtLeastImage } from "../../services/tools";
import { SpotifyImage } from "../../services/types";
import ArtistRadar from "../../tunelore/artist/ArtistRadar";
import LiveCard, { useLive } from "../../tunelore/concerts/LiveCard";
import DetailHero, {
  DetailPage,
  HeroChip,
} from "../../tunelore/design/DetailHero";
import FigureTiles, { Figure } from "../../tunelore/design/FigureTiles";
import MediaRow from "../../tunelore/design/MediaRow";
import TopMonths from "../../tunelore/design/TopMonths";
import { useExternalLink } from "../../tunelore/links";
import ArtistContextMenu from "./ArtistContextMenu";
import DayRepartition from "./DayRepartition";
import FirstAndLast from "./FirstAndLast";
import { MostListenedTracksContextMenuButton } from "./mostListenedTracksContextMenuButton/mostListenedTracksContextMenuButton";

import s from "./index.module.css";

interface ArtistStatsProps {
  artistId: string;
  stats: ArtistStatsResponse;
}

export default function ArtistStats({ artistId, stats }: ArtistStatsProps) {
  const blacklisted = useSelector(selectBlacklistedArtist(artistId));
  const rank = useAPI(api.getArtistRank, artistId);
  const live = useLive("artist", artistId);
  const external = useExternalLink();

  if (!stats) {
    return <CircularProgress />;
  }

  const image = stats.artist.images?.length
    ? getAtLeastImage(stats.artist.images, 320)
    : null;
  const since = DateFormatter.toMonthStringYear(
    new Date(stats.firstLast.first.played_at),
  );
  const spotifyUrl = stats.artist.external_urls?.spotify as string | undefined;
  const figures: Figure[] = [
    { label: "Plays", value: stats.total.count.toLocaleString() },
    { label: "Rank", value: rank ? `#${rank.index + 1}` : "–" },
  ];
  if (live && live.count > 0) {
    figures.push({
      label: "Seen live",
      value: `${live.count}×`,
      href: "#live",
      live: true,
    });
  }

  return (
    <DetailPage>
      <DetailHero
        image={image}
        round
        chips={stats.artist.genres.slice(0, 3).map((g) => (
          <HeroChip key={g}>{g}</HeroChip>
        ))}
        title={stats.artist.name}
        lines={[`Listening since ${since}`]}
        actions={
          <>
            {spotifyUrl && (
              <Button variant="contained" {...external(spotifyUrl)}>
                Open in Spotify
              </Button>
            )}
            <ArtistContextMenu
              artistId={stats.artist.id}
              artistName={stats.artist.name}
              blacklisted={blacklisted}
            />
          </>
        }
      />
      <FigureTiles figures={figures} />
      <Grid container spacing={2} sx={{ alignItems: "flex-start" }}>
        <Grid container size={{ xs: 12, lg: 6 }} spacing={2}>
          <Grid size={{ xs: 12 }}>
            <TitleCard
              title="Most played songs"
              right={
                <MostListenedTracksContextMenuButton artistId={artistId} />
              }>
              {stats.mostListened.map((ml, k) => (
                <MediaRow
                  key={ml.track.id}
                  to={`/song/${ml.track.id}`}
                  rank={k + 1}
                  image={cover(ml.track.album.images)}
                  title={ml.track.name}
                  sub={ml.track.album.name}
                  right={ml.count.toLocaleString()}
                />
              ))}
            </TitleCard>
          </Grid>
          <Grid size={{ xs: 12 }}>
            <TitleCard title="Most played albums">
              {stats.albumMostListened.map((ml, k) => (
                <MediaRow
                  key={ml.album.id}
                  to={`/album/${ml.album.id}`}
                  rank={k + 1}
                  image={cover(ml.album.images)}
                  title={ml.album.name}
                  sub={ml.album.release_date?.slice(0, 4)}
                  right={ml.count.toLocaleString()}
                />
              ))}
            </TitleCard>
          </Grid>
          <Grid size={{ xs: 12 }}>
            <LiveCard kind="artist" data={live} />
          </Grid>
        </Grid>
        <Grid container size={{ xs: 12, lg: 6 }} spacing={2}>
          <Grid size={{ xs: 12 }}>
            <TitleCard title="Your top months">
              <TopMonths periods={stats.bestPeriod} />
            </TitleCard>
          </Grid>
          <Grid size={{ xs: 12 }}>
            <FirstAndLast
              firstImages={stats.firstLast.first.track.album.images}
              lastImages={stats.firstLast.last.track.album.images}
              firstDate={new Date(stats.firstLast.first.played_at)}
              lastDate={new Date(stats.firstLast.last.played_at)}
              firstElement={
                <InlineTrack
                  track={stats.firstLast.first.track}
                  size="normal"
                />
              }
              lastElement={
                <InlineTrack track={stats.firstLast.last.track} size="normal" />
              }
            />
          </Grid>
          <Grid size={{ xs: 12 }}>
            <DayRepartition stats={stats.dayRepartition} className={s.chart} />
          </Grid>
          <Grid size={{ xs: 12 }}>
            <ArtistRadar artistId={artistId} />
          </Grid>
        </Grid>
      </Grid>
    </DetailPage>
  );
}

const cover = (images: SpotifyImage[] | undefined) =>
  images?.length ? getAtLeastImage(images, 48) : null;
