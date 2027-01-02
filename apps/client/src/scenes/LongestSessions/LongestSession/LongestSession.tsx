import { ExpandMore } from "@mui/icons-material";
import { Accordion, AccordionDetails, AccordionSummary } from "@mui/material";
import clsx from "clsx";
import { useState } from "react";

import ImageTwoLines from "../../../components/ImageTwoLines";
import InlineArtist from "../../../components/InlineArtist";
import InlineTrack from "../../../components/InlineTrack";
import PlayButton from "../../../components/PlayButton";
import Text from "../../../components/Text";
import { DateFormatter } from "../../../services/date";
import { useLoadArtists } from "../../../services/hooks/artist";
import { getAtLeastImage } from "../../../services/tools";
import { Track, TrackInfo } from "../../../services/types";
import { dateTile } from "../../../tunelore/concerts/listing";
import { hoursMinutes } from "../../../tunelore/hoursMinutes";

import tl from "../../../tunelore/concerts/index.module.css";
import s from "./index.module.css";

interface LongestSessionProps {
  rank: number;
  tracks: TrackInfo[];
  fullTracks: Record<string, Track>;
}

const COVERS = 5;

export default function LongestSession({
  rank,
  tracks,
  fullTracks,
}: LongestSessionProps) {
  const artistIds = [
    ...tracks.reduce((acc, track) => {
      acc.add(track.primaryArtistId);
      return acc;
    }, new Set<string>()),
  ];
  const { loaded, artists } = useLoadArtists(artistIds);
  const [expanded, setExpanded] = useState(false);

  const totalDuration = (() => {
    const first = tracks[0];
    const last = tracks[tracks.length - 1];
    if (!first || !last) {
      return "";
    }
    return hoursMinutes(
      new Date(last.played_at).getTime() +
        last.durationMs -
        new Date(first.played_at).getTime(),
    );
  })();

  const [firstTrack] = tracks;
  const lastTrack = tracks[tracks.length - 1];
  const lastEnd =
    lastTrack &&
    new Date(new Date(lastTrack.played_at).getTime() + lastTrack.durationMs);
  const tile = dateTile(firstTrack?.played_at ?? "", DateFormatter.locale());
  const covers = [
    ...new Set(
      tracks
        .map((t) => artists[t.primaryArtistId]?.images)
        .filter((images) => images && images.length > 0)
        .map((images) => getAtLeastImage(images!, 36)),
    ),
  ].slice(0, COVERS);

  if (!loaded || !firstTrack) {
    return null;
  }

  return (
    <Accordion
      elevation={0}
      className={s.accordion}
      expanded={expanded}
      onChange={(_, value) => setExpanded(value)}>
      <AccordionSummary expandIcon={<ExpandMore />}>
        <div className={s.summary}>
          <span className={tl.tile} aria-hidden>
            <span className={tl.tileWeekday}>{tile.weekday}</span>
            <span className={tl.tileDay}>{tile.day}</span>
            <span className={tl.tileMonth}>{tile.month}</span>
          </span>
          <span className={s.texts}>
            <span className={s.length}>{totalDuration}</span>
            <span className={s.meta}>
              {tracks.length} songs ·{" "}
              <span className={s.times}>
                {DateFormatter.toTime(new Date(firstTrack.played_at))} –{" "}
                {lastEnd ? DateFormatter.toTime(lastEnd) : ""}
              </span>
            </span>
          </span>
          <span className={s.side}>
            <span className={s.rank}>#{rank}</span>
            <span className={s.covers} aria-hidden>
              {covers.map((url) => (
                <img key={url} src={url} alt="" />
              ))}
            </span>
          </span>
        </div>
      </AccordionSummary>
      <AccordionDetails>
        {tracks.map((track, index) => {
          const artist = artists[track.primaryArtistId];
          const fullTrack = fullTracks[track.id];
          return (
            <div key={track._id} className={clsx("play-button-holder", s.line)}>
              <Text size="normal">#{index + 1}</Text>
              <ImageTwoLines
                image={
                  <PlayButton
                    name={fullTrack?.name}
                    id={track.id}
                    covers={artists[track.primaryArtistId]?.images ?? []}
                  />
                }
                first={
                  fullTrack ? (
                    <InlineTrack size="normal" track={fullTrack} />
                  ) : null
                }
                second={
                  artist ? (
                    <InlineArtist
                      size="normal"
                      className={s.artist}
                      artist={artist}
                    />
                  ) : null
                }
              />
            </div>
          );
        })}
      </AccordionDetails>
    </Accordion>
  );
}
