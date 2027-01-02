import { useSelector } from "react-redux";
import { Link } from "react-router-dom";

import TitleCard from "../../components/TitleCard";
import { api } from "../../services/apis/api";
import { useAPI } from "../../services/hooks/hooks";
import { selectRawIntervalDetail } from "../../services/redux/modules/user/selector";
import { msToMinutes } from "../../services/stats";
import { getAtLeastImage } from "../../services/tools";
import type { SpotifyImage } from "../../services/types";
import MediaRow from "./MediaRow";

import s from "./HomeCards.module.css";

const cover = (images: SpotifyImage[] | undefined) =>
  images && images.length > 0 ? getAtLeastImage(images, 64) : null;

const plays = (count: number, ms: number) =>
  `${count.toLocaleString()} plays · ${msToMinutes(ms).toLocaleString()} min`;

/** Top artist, song and album of the period, one row each. */
export function HomeHighlights() {
  const { interval } = useSelector(selectRawIntervalDetail);
  const artist = useAPI(api.getBestArtists, interval.start, interval.end, 1, 0);
  const song = useAPI(api.getBestSongs, interval.start, interval.end, 1, 0);
  const album = useAPI(api.getBestAlbums, interval.start, interval.end, 1, 0);
  const a = artist?.[0];
  const t = song?.[0];
  const al = album?.[0];

  return (
    <TitleCard title="Highlights" className={s.card}>
      {/* Empty, not still loading or failed */}
      {artist && song && album && !a && !t && !al && (
        <p className={s.empty}>Nothing played in this period yet.</p>
      )}
      {a && (
        <MediaRow
          to={`/artist/${a.artist.id}`}
          image={cover(a.artist.images)}
          round
          kicker="Top artist"
          title={a.artist.name}
          sub={plays(a.count, a.duration_ms)}
        />
      )}
      {t && (
        <MediaRow
          to={`/song/${t.track.id}`}
          image={cover(t.album.images)}
          kicker="Top song"
          title={t.track.name}
          sub={plays(t.count, t.duration_ms)}
        />
      )}
      {al && (
        <MediaRow
          to={`/album/${al.album.id}`}
          image={cover(al.album.images)}
          kicker="Top album"
          title={al.album.name}
          sub={plays(al.count, al.duration_ms)}
        />
      )}
    </TitleCard>
  );
}

const TOP_SONGS = 5;

/** The five most played songs of the period. */
export function HomeTopSongs() {
  const { interval } = useSelector(selectRawIntervalDetail);
  const songs = useAPI(
    api.getBestSongs,
    interval.start,
    interval.end,
    TOP_SONGS,
    0,
  );
  return (
    <TitleCard
      title="Top songs"
      className={s.card}
      right={
        <Link className={s.seeAll} to="/top/songs">
          See all
        </Link>
      }>
      {songs?.length === 0 && (
        <p className={s.empty}>Nothing played in this period yet.</p>
      )}
      {songs?.map((x, i) => (
        <MediaRow
          key={x.track.id}
          to={`/song/${x.track.id}`}
          rank={i + 1}
          image={cover(x.album.images)}
          title={x.track.name}
          sub={x.artist.name}
          right={x.count.toLocaleString()}
        />
      ))}
    </TitleCard>
  );
}
