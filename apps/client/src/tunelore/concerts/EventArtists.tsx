import { Fragment } from "react";

import { DateFormatter } from "../../services/date";
import ArtistLink from "../common/ArtistLink";
import type { EventFeedItem } from "../types";

export default function EventArtists({
  artists,
}: {
  artists: EventFeedItem["artists"];
}) {
  return (
    <>
      {artists.map((a, i) => (
        <Fragment key={`${i}-${a.name}`}>
          {i > 0 && ", "}
          <ArtistLink id={a.artistId} name={a.name} />
        </Fragment>
      ))}
    </>
  );
}

export function formatEventDateTime(datetime: string) {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datetime);
  if (dateOnly) {
    const [y, mo, d] = dateOnly.slice(1).map(Number);
    return DateFormatter.toDayMonthYear(new Date(y!, mo! - 1, d));
  }
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(datetime)) {
    const abs = new Date(datetime);
    if (!Number.isNaN(abs.getTime())) {
      return DateFormatter.toWeekdayDayMonthTime(abs);
    }
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(datetime);
  if (!m) {
    return datetime;
  }
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  return DateFormatter.toWeekdayDayMonthTime(new Date(y!, mo! - 1, d, h, mi));
}
