import { Link } from "react-router-dom";

import type { EventFeedItem } from "../types";

import s from "./index.module.css";

export default function EventArtists({
  artists,
}: {
  artists: EventFeedItem["artists"];
}) {
  return (
    <div className={s.artists}>
      {artists.map((a, i) =>
        a.artistId ? (
          <Link
            key={`${i}-${a.name}`}
            to={`/artist/${a.artistId}`}
            onClick={(ev) => ev.stopPropagation()}>
            {a.name}
          </Link>
        ) : (
          <span key={`${i}-${a.name}`}>{a.name}</span>
        ),
      )}
    </div>
  );
}

export function formatEventDateTime(datetime: string, withTime: boolean) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(datetime);
  if (!m) {
    return datetime;
  }
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const date = new Date(y!, mo! - 1, d, h, mi);
  const day = date.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  if (!withTime) {
    return day;
  }
  return `${day}, ${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}
