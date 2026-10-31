import { Chip } from "@mui/material";
import { Link } from "react-router-dom";

import { apiAsset } from "../api";
import CoverPlay from "../common/CoverPlay";
import RadarRow from "../common/RadarRow";
import { formatEventDateTime } from "../dates";
import type { ConcertListItemDto } from "../types";
import { concertStart, listingNote, statusLabel } from "./status";

/** One tracked concert in "My concerts"; opens its detail page. */
export default function ConcertRow({ item }: { item: ConcertListItemDto }) {
  const { event, entry } = item;
  const date = formatEventDateTime(concertStart(event));
  const meta = [date, event.city, event.venueName].filter(Boolean).join(" · ");
  const acts = event.artists.map((a) => a.name).join(", ");
  // A text line, not a chip: a wide chip squeezed the title link to nothing on phones.
  const lines = [meta, acts, listingNote(event)].filter(
    (l): l is string => Boolean(l),
  );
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
      lines={lines}
      lineTitles={lines}
      actions={
        <Chip
          size="small"
          variant="outlined"
          label={
            entry.score !== null
              ? `${statusLabel(entry.status)} · ${entry.score}`
              : statusLabel(entry.status)
          }
        />
      }
    />
  );
}
