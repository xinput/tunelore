import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import { Button } from "@mui/material";
import clsx from "clsx";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import Loader from "../../components/Loader";
import { concertsApi } from "../api";
import RadarEmpty from "../common/RadarEmpty";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import { initials } from "./listing";

import s from "./index.module.css";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={s.statSection}>
      <h3 className={s.statHead}>{title}</h3>
      {children}
    </section>
  );
}

/** A row that links when the name is in the library. */
function Row({ to, children }: { to: string | null; children: ReactNode }) {
  return to ? (
    <Link className={clsx(s.statRow, s.statRowLink)} to={to}>
      {children}
      <ChevronRightRounded className={s.statChevron} fontSize="small" />
    </Link>
  ) : (
    <div className={s.statRow}>{children}</div>
  );
}

/** Figures over the concerts the user went to. */
export default function ConcertStats() {
  const { data, error, reload } = useTuneloreFeed(concertsApi.stats);
  if (error)
    return (
      <RadarEmpty
        text="Could not load your concert stats."
        action={<Button onClick={reload}>Retry</Button>}
      />
    );
  if (data === null) return <Loader />;
  if (data === false) return <RadarEmpty text="No concerts you went to yet." />;
  const max = Math.max(...data.perYear.map((y) => y.count));
  return (
    <div className={s.stats}>
      <div className={s.statTiles}>
        <div className={s.statTile}>
          <span>Concerts</span>
          <strong>{data.count}</strong>
        </div>
        <div className={s.statTile}>
          <span>Songs heard live</span>
          <strong>{data.songsHeard}</strong>
        </div>
      </div>

      {data.topArtists.length > 0 && (
        <Section title="Top artists">
          {data.topArtists.map((a) => (
            <Row key={a.name} to={a.artistId && `/artist/${a.artistId}`}>
              <span
                className={clsx(s.statAvatar, a.artistId && s.statAvatarOn)}
                aria-hidden>
                {initials(a.name)}
              </span>
              <span className={s.statName}>{a.name}</span>
              <span className={s.statCount}>{a.count}×</span>
            </Row>
          ))}
        </Section>
      )}

      {data.topSongs.length > 0 && (
        <Section title="Most heard songs">
          {data.topSongs.map((t, i) => (
            <div key={`${t.song} · ${t.artist}`} className={s.statRow}>
              <span className={clsx(s.statRank, i < 3 && s.statPodium)}>
                {i + 1}
              </span>
              <span className={s.statTexts}>
                {t.trackId ? (
                  <Link className={s.statName} to={`/song/${t.trackId}`}>
                    {t.song}
                  </Link>
                ) : (
                  <span className={s.statName}>{t.song}</span>
                )}
                {t.artistId ? (
                  <Link className={s.statArtist} to={`/artist/${t.artistId}`}>
                    {t.artist}
                  </Link>
                ) : (
                  <span className={s.statSub}>{t.artist}</span>
                )}
              </span>
              <span className={s.statCount}>{t.count}×</span>
            </div>
          ))}
        </Section>
      )}

      <Section title="Concerts per year">
        <ul className={s.bars}>
          {data.perYear.map((y) => (
            <li key={y.year}>
              <span className={s.barYear}>{y.year}</span>
              <span className={s.barTrack}>
                <span
                  className={s.bar}
                  style={{ width: `${(y.count / max) * 100}%` }}
                />
              </span>
              <span className={s.statCount}>{y.count}</span>
            </li>
          ))}
        </ul>
      </Section>

      {data.topVenues.length > 0 && (
        <Section title="Top venues">
          {data.topVenues.map((v) => (
            <div key={v.name} className={s.statRow}>
              <span className={s.statName}>{v.name}</span>
              <span className={s.statCount}>{v.count}×</span>
            </div>
          ))}
        </Section>
      )}

      {data.topCities.length > 0 && (
        <Section title="Top cities">
          {data.topCities.map((c) => (
            <div key={c.name} className={s.statRow}>
              <span className={s.statName}>{c.name}</span>
              <span className={s.statCount}>{c.count}×</span>
            </div>
          ))}
        </Section>
      )}
    </div>
  );
}
