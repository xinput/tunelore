import { Button } from "@mui/material";
import { useState } from "react";

import TitleCard from "../../components/TitleCard";
import { tuneloreApi } from "../api";
import { useTuneloreFeed, type TuneloreFeed } from "../common/useTuneloreFeed";
import { useExternalLink } from "../links";
import type { SongInfoDto } from "../types";
import { lyricsPreview } from "./lyrics";

import s from "./index.module.css";

/** Lines shown before "Show all lyrics". */
const PREVIEW_LINES = 16;
/** People listed per role before "+N more". */
const PEOPLE_SHOWN = 6;

export function useSongInfo(trackId: string): TuneloreFeed<SongInfoDto> {
  return useTuneloreFeed(() => tuneloreApi.songInfo(trackId), [trackId]);
}

function Source({ href, children }: { href: string; children: string }) {
  const external = useExternalLink();
  return (
    <a className={s.source} {...external(href)}>
      {children}
    </a>
  );
}

/** A few lines of background; nothing when no source has any. */
export function AboutCard({ info }: { info: TuneloreFeed<SongInfoDto> }) {
  const about = info.data?.about;
  if (!about) return null;
  return (
    <TitleCard title="About this song">
      <p className={s.about}>{about.text}</p>
      {about.url && (
        <Source href={about.url}>
          {about.source === "wikipedia"
            ? "Read more on Wikipedia"
            : "Read more on Last.fm"}
        </Source>
      )}
    </TitleCard>
  );
}

/** Who wrote, produced and played on the song; nothing without credits. */
export function CreditsCard({ info }: { info: TuneloreFeed<SongInfoDto> }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const data = info.data;
  if (!data || data.credits.length === 0) return null;
  return (
    <TitleCard title="Credits">
      <dl className={s.credits}>
        {data.credits.map(({ role, people }) => {
          const shown = open[role] ? people : people.slice(0, PEOPLE_SHOWN);
          const hidden = people.length - shown.length;
          return (
            <div key={role} className={s.creditRow}>
              <dt>{role}</dt>
              <dd>
                {shown.map((p) => (
                  <span key={p.name} className={s.person}>
                    {p.name}
                    {p.detail && (
                      <span className={s.detail}> · {p.detail}</span>
                    )}
                  </span>
                ))}
                {hidden > 0 && (
                  <button
                    type="button"
                    className={s.more}
                    onClick={() => setOpen((o) => ({ ...o, [role]: true }))}>
                    +{hidden} more
                  </button>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      {data.musicbrainzUrl && (
        <Source href={data.musicbrainzUrl}>Credits from MusicBrainz</Source>
      )}
    </TitleCard>
  );
}

export function LyricsCard({ info }: { info: TuneloreFeed<SongInfoDto> }) {
  const [all, setAll] = useState(false);
  const lyrics = info.data?.lyrics;

  let body: React.ReactNode;
  if (info.loading && !info.data) {
    body = <p className={s.muted}>Looking up lyrics…</p>;
  } else if (info.error) {
    body = <p className={s.muted}>Lyrics could not be loaded right now.</p>;
  } else if (!lyrics) {
    body = <p className={s.muted}>No lyrics found for this song.</p>;
  } else if (lyrics.instrumental && !lyrics.plain) {
    body = <p className={s.muted}>Instrumental</p>;
  } else {
    const preview = lyricsPreview(lyrics.plain, PREVIEW_LINES);
    body = (
      <>
        <p className={s.lyrics}>{all ? lyrics.plain : preview.text}</p>
        {preview.cut && (
          <Button size="small" onClick={() => setAll((a) => !a)}>
            {all ? "Show less" : "Show all lyrics"}
          </Button>
        )}
        <Source href="https://lrclib.net">Lyrics from LRCLIB</Source>
      </>
    );
  }
  return <TitleCard title="Lyrics">{body}</TitleCard>;
}
