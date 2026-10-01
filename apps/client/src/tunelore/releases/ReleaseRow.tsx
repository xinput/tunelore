import { OpenInNew } from "@mui/icons-material";
import { IconButton, Tooltip } from "@mui/material";
import axios from "axios";

import { DateFormatter } from "../../services/date";
import { alertMessage } from "../../services/redux/modules/message/reducer";
import { useAppDispatch } from "../../services/redux/tools";
import { tuneloreApi } from "../api";
import ArtistLink from "../common/ArtistLink";
import CoverPlay from "../common/CoverPlay";
import RadarRow from "../common/RadarRow";
import ReasonBadge from "../common/ReasonBadge";
import type { ReleaseFeedItem } from "../types";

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

  const typeLabel = TYPE_LABELS[release.type];
  const date = formatReleaseDate(release.releaseDate);
  const reasonTitle = [
    release.reasons.followed ? "Followed" : null,
    release.reasons.plays > 0 ? `${release.reasons.plays} plays` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <RadarRow
      media={
        <CoverPlay src={release.coverUrl} alt={release.title} onPlay={play} />
      }
      title={release.title}
      titleAttr={release.title}
      lines={[
        <span key="meta">
          <ArtistLink id={release.artistId} name={release.artistName} />
          {` · ${typeLabel} · ${date}`}
        </span>,
        <ReasonBadge key="reason" reasons={release.reasons} />,
      ]}
      lineTitles={[
        `${release.artistName} · ${typeLabel} · ${date}`,
        reasonTitle,
      ]}
      actions={
        <Tooltip title="Open in Spotify">
          <IconButton
            component="a"
            href={release.spotifyUrl}
            target="_blank"
            rel="noreferrer"
            aria-label="Open in Spotify">
            <OpenInNew />
          </IconButton>
        </Tooltip>
      }
    />
  );
}
