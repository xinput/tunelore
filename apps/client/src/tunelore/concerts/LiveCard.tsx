import { Button, Rating } from "@mui/material";
import { useState } from "react";

import TitleCard from "../../components/TitleCard";
import { apiAsset, concertsApi } from "../api";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import ListRow from "./ListRow";
import { starsFromScore } from "./status";

import s from "./index.module.css";

const SHOWN = 3;

/** "Seen live" on an artist page, "Heard live" on a song page; nothing without concerts. */
export default function LiveCard({
  kind,
  id,
}: {
  kind: "artist" | "track";
  id: string;
}) {
  const { data } = useTuneloreFeed(
    () =>
      kind === "artist"
        ? concertsApi.liveArtist(id)
        : concertsApi.liveTrack(id),
    [kind, id],
  );
  const [all, setAll] = useState(false);
  if (!data || data.count === 0) return null;

  const summary =
    kind === "artist"
      ? `${data.count} ${data.count === 1 ? "concert" : "concerts"}${
          data.songsHeard ? ` · ${data.songsHeard} songs heard` : ""
        }`
      : `${data.count}×`;
  const shown = all ? data.concerts : data.concerts.slice(0, SHOWN);

  return (
    <TitleCard
      title={kind === "artist" ? "Seen live" : "Heard live"}
      right={<span className={s.liveSummary}>{summary}</span>}>
      {shown.map((c) => {
        const stars = starsFromScore(c.score);
        return (
          <ListRow
            key={c.key}
            to={`/concerts/${encodeURIComponent(c.key)}`}
            date={c.date}
            past
            title={c.title}
            lines={[
              [c.venueName, c.city, c.date.slice(0, 4)]
                .filter(Boolean)
                .join(" · "),
              c.slot ?? null,
            ]}
            extra={
              stars !== null && (
                <Rating
                  className={s.rowStars}
                  value={stars}
                  precision={0.5}
                  size="small"
                  readOnly
                  aria-label={`Rated ${c.score} out of 10`}
                />
              )
            }
            posterSrc={apiAsset(c.posterUrl)}
          />
        );
      })}
      {!all && data.concerts.length > SHOWN && (
        <Button onClick={() => setAll(true)}>
          All {data.concerts.length} concerts
        </Button>
      )}
    </TitleCard>
  );
}
