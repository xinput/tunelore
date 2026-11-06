import { Button, CircularProgress, Grid } from "@mui/material";
import { Fragment } from "react";
import { Link } from "react-router-dom";

import InlineTrack from "../../components/InlineTrack";
import TitleCard from "../../components/TitleCard";
import { api, AlbumStatsResponse } from "../../services/apis/api";
import { useAPI } from "../../services/hooks/hooks";
import { msToDuration } from "../../services/stats";
import { getAtLeastImage } from "../../services/tools";
import DetailHero, { DetailPage } from "../../tunelore/design/DetailHero";
import FigureTiles from "../../tunelore/design/FigureTiles";
import MediaRow from "../../tunelore/design/MediaRow";
import TopMonths from "../../tunelore/design/TopMonths";
import { useExternalLink } from "../../tunelore/links";
import FirstAndLast from "../ArtistStats/FirstAndLast";

interface AlbumStatsProps {
  stats: AlbumStatsResponse;
}

export default function AlbumStats({ stats }: AlbumStatsProps) {
  const rank = useAPI(api.getAlbumRank, stats?.album.id ?? "");
  const external = useExternalLink();

  if (!stats) {
    return <CircularProgress />;
  }

  const image = stats.album.images?.length
    ? getAtLeastImage(stats.album.images, 320)
    : null;
  const thumb = stats.album.images?.length
    ? getAtLeastImage(stats.album.images, 48)
    : null;
  const spotifyUrl = (stats.album.external_urls as { spotify?: string })
    ?.spotify;
  const length = msToDuration(
    stats.tracks.reduce((acc, { track }) => track.duration_ms + acc, 0),
  );
  const year = stats.album.release_date?.slice(0, 4);

  return (
    <DetailPage>
      <DetailHero
        image={image}
        title={stats.album.name}
        lines={[
          <>
            {stats.artists.map((artist, k) => (
              <Fragment key={artist.id}>
                <Link to={`/artist/${artist.id}`}>{artist.name}</Link>
                {k < stats.artists.length - 1 && ", "}
              </Fragment>
            ))}
          </>,
          [year, `${stats.tracks.length} songs played`, length]
            .filter(Boolean)
            .join(" · "),
        ]}
        actions={
          spotifyUrl && (
            <Button variant="contained" {...external(spotifyUrl)}>
              Open in Spotify
            </Button>
          )
        }
      />
      <FigureTiles
        figures={[
          { label: "Plays", value: stats.total.count.toLocaleString() },
          { label: "Rank", value: rank ? `#${rank.index + 1}` : "–" },
          { label: "Songs", value: stats.tracks.length },
        ]}
      />
      <Grid container spacing={2} sx={{ alignItems: "flex-start" }}>
        <Grid size={{ xs: 12, lg: 6 }}>
          <TitleCard title="Most played songs">
            {stats.tracks.map(({ track, count }, k) => (
              <MediaRow
                key={track.id}
                to={`/song/${track.id}`}
                rank={k + 1}
                image={thumb}
                title={track.name}
                sub={msToDuration(track.duration_ms)}
                right={count.toLocaleString()}
              />
            ))}
          </TitleCard>
        </Grid>
        <Grid container size={{ xs: 12, lg: 6 }} spacing={2}>
          <Grid size={{ xs: 12 }}>
            <TitleCard title="Your top months">
              <TopMonths periods={stats.bestPeriod} />
            </TitleCard>
          </Grid>
          <Grid size={{ xs: 12 }}>
            <FirstAndLast
              firstImages={stats.album.images}
              lastImages={stats.album.images}
              firstDate={new Date(stats.firstLast.first.played_at)}
              lastDate={new Date(stats.firstLast.last.played_at)}
              firstElement={
                <InlineTrack
                  size="normal"
                  track={stats.firstLast.first.track}
                />
              }
              lastElement={
                <InlineTrack size="normal" track={stats.firstLast.last.track} />
              }
            />
          </Grid>
        </Grid>
      </Grid>
    </DetailPage>
  );
}
