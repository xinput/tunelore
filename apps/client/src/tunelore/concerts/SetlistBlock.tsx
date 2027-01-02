import { OpenInNew } from "@mui/icons-material";
import { Button } from "@mui/material";
import { Link } from "react-router-dom";

import type { ConcertEventDto, LineupActDto } from "../types";
import ActAvatar from "./ActAvatar";
import { groupSetlists } from "./setlists";

import s from "./index.module.css";

interface Props {
  event: ConcertEventDto;
  /** Acts linked to the library, to show their image and artist page. */
  lineup: LineupActDto[];
  canEdit: boolean;
  /** Shown when there is no setlist yet. */
  emptyText?: string;
  onHideStage: (venueId: string) => void;
}

/** "NOVELISTS" and "Novelists" are one act. */
const actKey = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "") || name.trim();

const songCount = (n: number) => (n === 1 ? "1 song" : `${n} songs`);

/** Setlists of a show, or of a festival by day and stage. */
export default function SetlistBlock({
  event,
  lineup,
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
                  <h4 className={s.stageName}>{stage.venue}</h4>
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
              {stage.acts.map((act) => {
                const linked = lineup.find(
                  (l) => actKey(l.name) === actKey(act.name),
                );
                const songs = act.sets.reduce((n, x) => n + x.songs.length, 0);
                return (
                  <div key={act.name} className={s.act}>
                    <div className={s.actHead}>
                      <ActAvatar name={act.name} act={linked} small />
                      <h4 className={s.actName}>
                        {linked?.artistId ? (
                          <Link to={`/artist/${linked.artistId}`}>
                            {act.name}
                          </Link>
                        ) : (
                          act.name
                        )}
                      </h4>
                      {songs > 0 && (
                        <span className={s.actMeta}>{songCount(songs)}</span>
                      )}
                      {act.url && (
                        <a
                          className={s.actSource}
                          href={act.url}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`${act.name} setlist on setlist.fm`}
                          title="Open on setlist.fm">
                          <OpenInNew fontSize="inherit" />
                        </a>
                      )}
                    </div>
                    {act.probable && (
                      <p className={s.probable}>
                        Probable setlist · from {act.date}
                      </p>
                    )}
                    {songs === 0 && (
                      <p className={s.note}>No songs listed on setlist.fm.</p>
                    )}
                    {act.sets
                      .filter((set) => set.songs.length > 0)
                      .map((set, i) => (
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
                                <span className={s.songName}>{song.name}</span>
                                {song.cover && (
                                  <span className={s.songNote}>
                                    {song.cover} cover
                                  </span>
                                )}
                                {song.with && (
                                  <span className={s.songNote}>
                                    with {song.with}
                                  </span>
                                )}
                                {song.tape && (
                                  <span className={s.songNote}>tape</span>
                                )}
                              </li>
                            ))}
                          </ol>
                        </div>
                      ))}
                  </div>
                );
              })}
            </div>
          ))}
        </section>
      ))}
      <p className={s.setlistSource}>
        Setlists from{" "}
        <a href="https://www.setlist.fm" target="_blank" rel="noreferrer">
          setlist.fm
        </a>
      </p>
    </div>
  );
}
