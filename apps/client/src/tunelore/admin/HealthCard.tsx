import { useEffect, useState } from "react";

import Text from "../../components/Text";
import TitleCard from "../../components/TitleCard";
import { tuneloreApi } from "../api";
import type {
  HealthEntryDto,
  HealthReportDto,
  ImportStatusDto,
} from "../types";
import { overallStatus, roughDuration, type Tone } from "./healthSummary";
import { formatDuration, relativeTime } from "./relativeTime";

import s from "./HealthCard.module.css";

const REFRESH_MS = 60_000;

const DOT: Record<Tone, string> = {
  ok: s.dotOk,
  paused: s.dotPaused,
  bad: s.dotBad,
};
/** Bar and legend colors of the request sources, in bySource order. */
const SOURCE_COLORS = [
  "var(--tl-teal)",
  "var(--tl-blue)",
  "var(--tl-warn)",
  "var(--tl-violet)",
  "var(--tl-text-faint)",
];

const n = (v: number) => v.toLocaleString();

function Meter({ used, total }: { used: number; total: number }) {
  const pct = total > 0 ? Math.min(100, (used / total) * 100) : 0;
  return (
    <div className={s.meter} role="presentation">
      <div className={s.meterFill} style={{ width: `${pct}%` }} />
    </div>
  );
}

function EntryRow({ entry }: { entry: HealthEntryDto }) {
  const failing = entry.failuresInARow > 0;
  const paused = !failing && entry.paused;
  const tone: Tone = failing ? "bad" : paused ? "paused" : "ok";
  return (
    <li className={s.row}>
      <span
        className={DOT[tone]}
        role="img"
        aria-label={failing ? "Failing" : paused ? "Paused" : "OK"}
      />
      <div className={s.rowText}>
        <div className={s.rowLine}>
          <span className={s.label}>{entry.label}</span>
          <span className={s.when}>
            {entry.lastSuccessAt ? relativeTime(entry.lastSuccessAt) : "never"}
          </span>
        </div>
        {tone === "ok" && (
          <span className={s.ok} aria-hidden="true">
            OK
          </span>
        )}
        {paused && (
          <span className={s.paused}>Waiting for the Spotify rate limit</span>
        )}
        {failing && (
          <span className={s.error}>
            {entry.failuresInARow}{" "}
            {entry.failuresInARow === 1 ? "failure" : "failures"} in a row
            {entry.lastError ? `: ${entry.lastError}` : ""}
          </span>
        )}
      </div>
    </li>
  );
}

function EntryList({
  title,
  hint,
  entries,
  empty,
}: {
  title: string;
  hint: string;
  entries: HealthEntryDto[];
  empty: string;
}) {
  return (
    <section className={s.section}>
      <div className={s.rowLine}>
        <Text element="h4" size="normal" className={s.sectionTitle}>
          {title}
        </Text>
        <span className={s.when}>{hint}</span>
      </div>
      {entries.length === 0 ? (
        <span className={s.meta}>{empty}</span>
      ) : (
        <ul className={s.list}>
          {entries.map((e) => (
            <EntryRow key={e.key} entry={e} />
          ))}
        </ul>
      )}
    </section>
  );
}

function SpotifySection({ spotify }: { spotify: HealthReportDto["spotify"] }) {
  const total = spotify.bySource.reduce((a, r) => a + r.lastDay, 0);
  return (
    <section className={s.section}>
      <Text element="h4" size="normal" className={s.sectionTitle}>
        Spotify requests
      </Text>
      <span className={s.meta}>
        {n(spotify.sentLastHour)} in the last hour · {n(spotify.sentLastDay)} in
        the last 24 hours
      </span>
      {total > 0 && (
        <>
          <div className={s.stack} role="presentation">
            {spotify.bySource.map((r, i) => (
              <div
                key={r.source}
                style={{
                  width: `${(r.lastDay / total) * 100}%`,
                  background: SOURCE_COLORS[i % SOURCE_COLORS.length],
                }}
              />
            ))}
          </div>
          <ul className={s.legend}>
            {spotify.bySource.map((r, i) => (
              <li key={r.source}>
                <span
                  className={s.swatch}
                  style={{
                    background: SOURCE_COLORS[i % SOURCE_COLORS.length],
                  }}
                />
                <span className={s.legendLabel}>{r.label}</span>
                <span className={s.legendCount}>{n(r.lastDay)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {spotify.blockCause && (
        <span className={spotify.blockedUntil ? s.error : s.meta}>
          {spotify.blockedUntil ? "Paused because of" : "Last pause"}: a 429 on{" "}
          <code className={s.code}>{spotify.blockCause.path}</code> from{" "}
          {spotify.blockCause.sourceLabel},{" "}
          {relativeTime(spotify.blockCause.at)}. Spotify asked to wait{" "}
          {formatDuration(spotify.blockCause.retryAfterMs)}.
        </span>
      )}
      <details className={s.details}>
        <summary>Details</summary>
        <div className={s.detailsBody}>
          {spotify.bySource.length > 0 && (
            <table className={s.table}>
              <thead>
                <tr>
                  <th>Sent by</th>
                  <th>1 h</th>
                  <th>24 h</th>
                </tr>
              </thead>
              <tbody>
                {spotify.bySource.map((r) => (
                  <tr key={r.source}>
                    <td>{r.label}</td>
                    <td>{n(r.lastHour)}</td>
                    <td>{n(r.lastDay)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {spotify.topPaths.length > 0 && (
            <>
              <span className={s.meta}>Most used endpoints (24 h)</span>
              <ul className={s.paths}>
                {spotify.topPaths.map((p) => (
                  <li key={p.path}>
                    <code className={s.code}>{p.path}</code>
                    <span className={s.legendCount}>{n(p.count)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <span className={s.meta}>
            Counts start at the last server restart.
          </span>
        </div>
      </details>
    </section>
  );
}

function ImportSection({ status }: { status: ImportStatusDto | null }) {
  if (status === null) {
    return (
      <section className={s.section}>
        <Text element="h4" size="normal" className={s.sectionTitle}>
          History import
        </Text>
        <span className={s.meta}>Could not load the import status.</span>
      </section>
    );
  }
  if (status.waitingTracks === 0 && status.usedLastDay === 0) return null;
  return (
    <section className={s.section}>
      <Text element="h4" size="normal" className={s.sectionTitle}>
        History import
      </Text>
      {status.waitingTracks === 0 ? (
        <span className={s.meta}>Every imported play has its track info.</span>
      ) : (
        <>
          <span>
            {n(status.waitingTracks)}{" "}
            {status.waitingTracks === 1 ? "song" : "songs"} still to look up
            {status.waitingPlays !== status.waitingTracks &&
              ` (${n(status.waitingPlays)} plays)`}
          </span>
          <span className={s.meta}>
            {status.tracksPerHour === 0 || status.etaMs === null
              ? "The budget is too small to look up any song; raise IMPORT_SPOTIFY_REQUESTS_PER_DAY."
              : `About ${n(status.tracksPerHour)} songs per hour, done in ${roughDuration(status.etaMs)}.`}
          </span>
        </>
      )}
      <div className={s.rowLine}>
        <span className={s.meta}>Budget this hour</span>
        <span className={s.when}>
          {n(status.usedLastHour)} of {n(status.perHour)} requests
        </span>
      </div>
      <Meter used={status.usedLastHour} total={status.perHour} />
      <span className={s.faint}>
        {n(status.perDay)} requests a day (IMPORT_SPOTIFY_REQUESTS_PER_DAY),
        {status.perRun === null
          ? ` checked every ${status.runEveryMinutes} minutes, too few to spread over the runs.`
          : ` spread over runs every ${status.runEveryMinutes} minutes.`}{" "}
        A song costs about {status.requestsPerTrack} requests (track, album,
        artist if new).
      </span>
    </section>
  );
}

/**
 * Admin overview: overall status, Spotify usage, the history import's
 * progress, the last run of each scheduled job and each user's play polling.
 * Failure streaks also go out as push/ntfy alerts to admins.
 */
export default function HealthCard() {
  const [report, setReport] = useState<HealthReportDto | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        setReport((await tuneloreApi.adminHealth()).data);
        setFailed(false);
      } catch {
        setFailed(true);
      }
      if (cancelled) return;
      timer = setTimeout(load, REFRESH_MS);
    };
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  if (!report) {
    return (
      <TitleCard title="Health">
        <Text size="normal">
          {failed ? "Could not load the health report." : "Loading…"}
        </Text>
      </TitleCard>
    );
  }
  const status = overallStatus(report);
  return (
    <TitleCard title="Health">
      <div className={s.root}>
        {failed && (
          <span className={s.error}>
            Could not refresh. This is the last report.
          </span>
        )}
        <div className={`${s.banner} ${s[`banner_${status.tone}`]}`}>
          <span className={DOT[status.tone]} aria-hidden="true" />
          <span className={s.bannerTitle}>{status.title}</span>
        </div>
        <SpotifySection spotify={report.spotify} />
        <ImportSection status={report.import} />
        <EntryList
          title="Jobs"
          hint="last success"
          entries={report.jobs}
          empty="No job has run since this was added."
        />
        <EntryList
          title="Play polling"
          hint="last success"
          entries={report.users}
          empty="No user has been polled since this was added."
        />
      </div>
    </TitleCard>
  );
}
