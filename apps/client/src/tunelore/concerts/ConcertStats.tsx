import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import Loader from "../../components/Loader";
import { concertsApi } from "../api";
import RadarEmpty from "../common/RadarEmpty";
import { useTuneloreFeed } from "../common/useTuneloreFeed";

import s from "./index.module.css";

function TopList({
  title,
  rows,
}: {
  title: string;
  rows: { key: string; label: ReactNode; count: number }[];
}) {
  if (rows.length === 0) return null;
  return (
    <section className={s.statList}>
      <h3 className={s.sectionTitle}>{title}</h3>
      <ol>
        {rows.map((r) => (
          <li key={r.key}>
            <span className={s.statLabel}>{r.label}</span>
            <span className={s.statCount}>{r.count}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** A link when the name is in the library, else plain text. */
function Linked({ to, children }: { to: string | null; children: ReactNode }) {
  return to ? (
    <Link className={s.statLink} to={to}>
      {children}
    </Link>
  ) : (
    <>{children}</>
  );
}

/** Figures over the concerts the user went to. */
export default function ConcertStats() {
  const { data, error } = useTuneloreFeed(concertsApi.stats);
  if (error) return <RadarEmpty text="Could not load your concert stats." />;
  if (data === null) return <Loader />;
  if (data === false) return <RadarEmpty text="No concerts you went to yet." />;
  const max = Math.max(...data.perYear.map((y) => y.count));
  return (
    <div className={s.stats}>
      <p className={s.statsSummary}>
        {data.count} concerts · {data.songsHeard} songs heard live
      </p>
      <section>
        <h3 className={s.sectionTitle}>Concerts per year</h3>
        <ul className={s.bars}>
          {data.perYear.map((y) => (
            <li key={y.year}>
              <span className={s.barYear}>{y.year}</span>
              <span
                className={s.bar}
                style={{ width: `${(y.count / max) * 100}%` }}
              />
              <span className={s.statCount}>{y.count}</span>
            </li>
          ))}
        </ul>
      </section>
      <div className={s.statGrid}>
        <TopList
          title="Top artists"
          rows={data.topArtists.map((a) => ({
            key: a.name,
            label: (
              <Linked to={a.artistId && `/artist/${a.artistId}`}>
                {a.name}
              </Linked>
            ),
            count: a.count,
          }))}
        />
        <TopList
          title="Top venues"
          rows={data.topVenues.map((a) => ({
            key: a.name,
            label: a.name,
            count: a.count,
          }))}
        />
        <TopList
          title="Top cities"
          rows={data.topCities.map((a) => ({
            key: a.name,
            label: a.name,
            count: a.count,
          }))}
        />
        <TopList
          title="Most heard songs"
          rows={data.topSongs.map((t) => ({
            key: `${t.song} · ${t.artist}`,
            label: (
              <>
                <Linked to={t.trackId && `/song/${t.trackId}`}>{t.song}</Linked>
                {" · "}
                <Linked to={t.artistId && `/artist/${t.artistId}`}>
                  {t.artist}
                </Linked>
              </>
            ),
            count: t.count,
          }))}
        />
      </div>
    </div>
  );
}
