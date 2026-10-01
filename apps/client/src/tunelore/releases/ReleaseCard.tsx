import { PlayArrow } from "@mui/icons-material";
import { IconButton } from "@mui/material";
import axios from "axios";
import { Link } from "react-router-dom";

import { DateFormatter } from "../../services/date";
import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { tuneloreApi } from "../api";
import ReasonBadge from "../common/ReasonBadge";
import type { ReleaseFeedItem } from "../types";

import s from "./index.module.css";

const TYPE_LABELS = { album: "Album", single: "Single", ep: "EP" } as const;

function formatReleaseDate(releaseDate: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) {
    return releaseDate;
  }
  const [y, m, d] = releaseDate.split("-").map(Number);
  return DateFormatter.toDayMonthYear(new Date(y!, m! - 1, d));
}

export default function ReleaseCard({ release }: { release: ReleaseFeedItem }) {
  const dispatch = useAppDispatch();

  const play = async () => {
    try {
      await tuneloreApi.playAlbum(release.spotifyUri);
    } catch (e) {
      const status = axios.isAxiosError(e)
        ? e.response?.data?.spotifyStatus
        : undefined;
      let message = "Could not play album";
      if (status === 404) {
        message = "Could not play the album, no active player detected";
      } else if (status === 403) {
        message = "You cannot play from the platform without a premium account";
      }
      dispatch(alertMessage({ level: "error", message }));
    }
  };

  return (
    <div className={s.card}>
      <div className={s.cover}>
        <img
          className={s.image}
          alt="cover"
          src={release.coverUrl ?? "/no_data.png"}
          height={64}
          width={64}
        />
        <IconButton onClick={play} aria-label="Play album">
          <PlayArrow className={s.icon} />
        </IconButton>
      </div>
      <div className={s.info}>
        <span className={s.title} title={release.title}>
          {release.title}
        </span>
        <Link to={`/artist/${release.artistId}`}>{release.artistName}</Link>
        <div className={s.meta}>
          <span>{TYPE_LABELS[release.type]}</span>
          <span>{formatReleaseDate(release.releaseDate)}</span>
          <ReasonBadge reasons={release.reasons} />
        </div>
      </div>
      <a href={release.spotifyUrl} target="_blank" rel="noreferrer">
        Open in Spotify
      </a>
    </div>
  );
}
