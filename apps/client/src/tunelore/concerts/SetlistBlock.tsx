import { Button } from "@mui/material";

import type { ConcertEventDto } from "../types";
import { groupSetlists } from "./setlists";

import s from "./index.module.css";

interface Props {
  event: ConcertEventDto;
  canEdit: boolean;
  /** Shown when there is no setlist yet. */
  emptyText?: string;
  onHideStage: (venueId: string) => void;
}

/** Setlists of a show, or of a festival by day and stage. */
export default function SetlistBlock({
  event,
  canEdit,
  emptyText,
  onHideStage,
}: Props) {
  const days = groupSetlists(event.setlists, event.hiddenVenues, event.date);
  if (days.length === 0) {
    return (
      <p className={s.note}>
        {emptyText ??
          "No setlists yet. setlist.fm is checked again in the days after the show."}
      </p>
    );
  }
  const festival = event.isFestival;
  return (
    <div className={s.setlists}>
      {days.map((day) => (
        <section key={day.day}>
          {days.length > 1 && <h3 className={s.sectionTitle}>{day.day}</h3>}
          {day.stages.map((stage) => (
            <div key={stage.venueId} className={s.stage}>
              {festival && (
                <div className={s.stageHead}>
                  <h4>{stage.venue}</h4>
                  {canEdit && (
                    <Button
                      size="small"
                      color="inherit"
                      onClick={() => onHideStage(stage.venueId)}>
                      Not part of this event
                    </Button>
                  )}
                </div>
              )}
              {stage.acts.map((act) => (
                <div key={act.name} className={s.act}>
                  <h4 className={s.actName}>
                    {act.url ? (
                      <a href={act.url} target="_blank" rel="noreferrer">
                        {act.name}
                      </a>
                    ) : (
                      act.name
                    )}
                  </h4>
                  {act.probable && (
                    <p className={s.probable}>
                      Probable setlist · from {act.date} (
                      <a href={act.url} target="_blank" rel="noreferrer">
                        setlist.fm
                      </a>
                      )
                    </p>
                  )}
                  {act.sets.map((set, i) => (
                    <div key={i}>
                      {(set.name || set.encore > 0) && (
                        <p className={s.setName}>
                          {set.name || `Encore ${set.encore}`}
                        </p>
                      )}
                      <ol className={s.songs}>
                        {set.songs.map((song, j) => (
                          <li
                            key={j}
                            className={song.tape ? s.tape : undefined}>
                            {song.name}
                            {song.cover && (
                              <span className={s.songNote}>
                                {" "}
                                ({song.cover} cover)
                              </span>
                            )}
                            {song.with && (
                              <span className={s.songNote}>
                                {" "}
                                with {song.with}
                              </span>
                            )}
                            {song.tape && (
                              <span className={s.songNote}> (tape)</span>
                            )}
                          </li>
                        ))}
                      </ol>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </section>
      ))}
      <p className={s.note}>
        Setlists from{" "}
        <a href="https://www.setlist.fm" target="_blank" rel="noreferrer">
          setlist.fm
        </a>
      </p>
    </div>
  );
}
