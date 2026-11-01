import { Rating } from "@mui/material";

import { apiAsset } from "../api";
import type { ConcertListItemDto } from "../types";
import ListRow from "./ListRow";
import { concertStart, starsFromScore } from "./status";

import s from "./index.module.css";

/** One tracked concert in "My concerts"; opens its detail page. */
export default function ConcertRow({
  item,
  past,
}: {
  item: ConcertListItemDto;
  past?: boolean;
}) {
  const { event, entry } = item;
  const where = [event.venueName, event.city, past ? null : event.time]
    .filter(Boolean)
    .join(" · ");
  const stars = past ? starsFromScore(entry.score) : null;
  return (
    <ListRow
      to={`/concerts/${encodeURIComponent(event.key)}`}
      date={concertStart(event)}
      past={past}
      title={event.title}
      lines={[where]}
      note={
        !past && event.source === "eventim" && !event.eventimListed
          ? "Off Eventim"
          : null
      }
      extra={
        stars !== null && (
          <Rating
            className={s.rowStars}
            value={stars}
            precision={0.5}
            size="small"
            readOnly
            aria-label={`Rated ${entry.score} out of 10`}
          />
        )
      }
      posterSrc={apiAsset(item.posterUrl)}
      badge={event.isFestival ? "Festival" : undefined}
    />
  );
}
