import { Chip } from "@mui/material";
import { Link } from "react-router-dom";

import { apiAsset } from "../api";
import CoverPlay from "../common/CoverPlay";
import RadarRow from "../common/RadarRow";
import { formatEventDateTime } from "../dates";
import type { ConcertListItemDto } from "../types";
import { concertStart, statusLabel } from "./status";

/** One tracked concert in "My concerts"; opens its detail page. */
export default function ConcertRow({ item }: { item: ConcertListItemDto }) {
  const { event, entry } = item;
  const date = formatEventDateTime(concertStart(event));
  const meta = [date, event.city, event.venueName].filter(Boolean).join(" · ");
  const acts = event.artists.map((a) => a.name).join(", ");
  return (
    <RadarRow
      media={
        <CoverPlay
          src={apiAsset(item.posterUrl)}
          alt=""
          badge={event.isFestival ? "Festival" : undefined}
        />
      }
      title={
        <Link to={`/concerts/${encodeURIComponent(event.key)}`}>
          {event.title}
        </Link>
      }
      titleAttr={event.title}
      lines={[meta, acts].filter(Boolean)}
      lineTitles={[meta, acts]}
      actions={
        <>
          {!event.eventimListed && (
            <Chip size="small" label="Not on Eventim anymore" />
          )}
          <Chip
            size="small"
            variant="outlined"
            label={
              entry.score !== null
                ? `${statusLabel(entry.status)} · ${entry.score}`
                : statusLabel(entry.status)
            }
          />
        </>
      }
    />
  );
}
