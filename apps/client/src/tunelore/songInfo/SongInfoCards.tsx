import { Button } from "@mui/material";
import { useState } from "react";

import TitleCard from "../../components/TitleCard";
import { useIsGuest } from "../../services/hooks/hooks";
import { tuneloreApi } from "../api";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import { useExternalLink } from "../links";
import type { SongInfoDto } from "../types";
import { lyricsNote, lyricsPreview } from "./lyrics";

import s from "./index.module.css";

/** Lines shown before "Show all lyrics". */
const PREVIEW_LINES = 16;
/** People listed per role before "+N more". */
const PEOPLE_SHOWN = 6;

/** Credits and background; null while loading and for guests, who get a 401. */
export function useSongInfo(trackId: string): SongInfoDto | null {
  const isGuest = useIsGuest();
  const { data } = useTuneloreFeed<SongInfoDto | null>(
    () =>
      isGuest ? Promise.resolve({ data: null }) : tuneloreApi.songInfo(trackId),
    [trackId, isGuest],
  );
  return data;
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
export function AboutCard({ info }: { info: SongInfoDto | null }) {
  const about = info?.about;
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
export function CreditsCard({ info }: { info: SongInfoDto | null }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  if (!info || info.credits.length === 0) return null;
  return (
    <TitleCard title="Credits">
      <dl className={s.credits}>
        {info.credits.map(({ role, people }) => {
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
      {info.musicbrainzUrl && (
        <Source href={info.musicbrainzUrl}>Credits from MusicBrainz</Source>
      )}
    </TitleCard>
  );
}

/** Not for guests: the lyrics route needs a login. */
export function LyricsCard({ trackId }: { trackId: string }) {
  const [all, setAll] = useState(false);
  const feed = useTuneloreFeed(
    () => tuneloreApi.songLyrics(trackId),
    [trackId],
  );
  const note = lyricsNote(feed);
  const plain = feed.data?.lyrics?.plain ?? "";
  const preview = lyricsPreview(plain, PREVIEW_LINES);

  return (
    <TitleCard title="Lyrics">
      {note ? (
        <p className={s.muted}>{note}</p>
      ) : (
        <>
          <p className={s.lyrics}>{all ? plain : preview.text}</p>
          {preview.cut && (
            <Button size="small" onClick={() => setAll((a) => !a)}>
              {all ? "Show less" : "Show all lyrics"}
            </Button>
          )}
          <Source href="https://lrclib.net">Lyrics from LRCLIB</Source>
        </>
      )}
    </TitleCard>
  );
}
