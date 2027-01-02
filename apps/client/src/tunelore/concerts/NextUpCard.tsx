import { IosShare, MusicNoteOutlined } from "@mui/icons-material";
import { Button, IconButton } from "@mui/material";
import { useState } from "react";
import { Link } from "react-router-dom";

import { apiAsset } from "../api";
import { formatEventDateTime } from "../dates";
import ShareConcertDialog from "../shareConcert/ShareConcertDialog";
import type { ConcertListItemDto } from "../types";
import { concertStart, whenLabel } from "./status";

import s from "./index.module.css";

/** The soonest tracked concert, big, with a share button. */
export default function NextUpCard({ item }: { item: ConcertListItemDto }) {
  const { event, entry } = item;
  const [sharing, setSharing] = useState(false);
  const poster = apiAsset(item.posterUrl);
  const when = whenLabel(event, new Date());
  const place = [event.venueName, event.city].filter(Boolean).join(" · ");
  return (
    <section className={s.nextUp} aria-label="Next up">
      {poster ? (
        <img className={s.nextUpPoster} src={poster} alt="" />
      ) : (
        <span className={s.nextUpPoster}>
          <MusicNoteOutlined aria-hidden />
        </span>
      )}
      <div className={s.nextUpTexts}>
        <span className={s.nextUpChip}>
          Next up · {when.charAt(0).toLowerCase() + when.slice(1)}
        </span>
        <span className={s.nextUpTitle}>{event.title}</span>
        <span className={s.nextUpMeta}>
          {formatEventDateTime(concertStart(event))}
        </span>
        {place && <span className={s.nextUpMeta}>{place}</span>}
        <div className={s.nextUpActions}>
          <Button
            component={Link}
            to={`/concerts/${encodeURIComponent(event.key)}`}
            variant="outlined">
            Details
          </Button>
          <IconButton
            className={s.iconButton}
            aria-label={`Share ${event.title}`}
            onClick={() => setSharing(true)}>
            <IosShare fontSize="small" />
          </IconButton>
        </div>
      </div>
      <ShareConcertDialog
        concert={{ event, posterUrl: poster, score: entry.score }}
        open={sharing}
        onClose={() => setSharing(false)}
      />
    </section>
  );
}
