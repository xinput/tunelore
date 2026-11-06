import { useEffect, useState } from "react";

import Text from "../../components/Text";
import TitleCard from "../../components/TitleCard";
import { tuneloreApi } from "../api";
import type { HealthEntryDto, HealthReportDto } from "../types";
import { formatDuration, relativeTime } from "./relativeTime";

import s from "./HealthCard.module.css";

const REFRESH_MS = 60_000;

function EntryRow({ entry }: { entry: HealthEntryDto }) {
  const failing = entry.failuresInARow > 0;
  const paused = !failing && entry.paused;
  return (
    <li className={s.row}>
      <span
        className={failing ? s.dotBad : paused ? s.dotPaused : s.dotOk}
        aria-label={failing ? "Failing" : paused ? "Paused" : "OK"}
      />
      <div className={s.rowText}>
        <span className={s.label}>{entry.label}</span>
        <span className={s.meta}>
          {entry.lastSuccessAt
            ? `Last success ${relativeTime(entry.lastSuccessAt)}`
            : "No success yet"}
          {failing &&
            ` · ${entry.failuresInARow} ${entry.failuresInARow === 1 ? "failure" : "failures"} in a row`}
        </span>
        {paused && (
          <span className={s.paused}>Paused by the Spotify rate limit</span>
        )}
        {failing && entry.lastError && (
          <span className={s.error}>{entry.lastError}</span>
        )}
      </div>
    </li>
  );
}

function EntryList({
  title,
  entries,
  empty,
}: {
  title: string;
  entries: HealthEntryDto[];
  empty: string;
}) {
  return (
    <section className={s.section}>
      <Text element="h4" size="normal" className={s.sectionTitle}>
        {title}
      </Text>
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

/**
 * Admin overview: Spotify usage and block state, the last run of each
 * scheduled job and each user's play polling. Failure streaks also go out as
 * push/ntfy alerts to admins.
 */
export default function HealthCard() {
  const [report, setReport] = useState<HealthReportDto | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        setReport((await tuneloreApi.adminHealth()).data);
        setFailed(false);
      } catch {
        setFailed(true);
      }
      timer = setTimeout(load, REFRESH_MS);
    };
    void load();
    return () => clearTimeout(timer);
  }, []);

  return (
    <TitleCard title="Health">
      {!report ? (
        <Text size="normal">
          {failed ? "Could not load the health report." : "Loading…"}
        </Text>
      ) : (
        <div className={s.root}>
          <section className={s.section}>
            <Text element="h4" size="normal" className={s.sectionTitle}>
              Spotify
            </Text>
            <span className={report.spotify.blockedUntil ? s.error : s.meta}>
              {report.spotify.blockedUntil
                ? `Blocked by a rate limit until ${new Date(report.spotify.blockedUntil).toLocaleString()}`
                : "Not blocked"}
            </span>
            {report.spotify.blockCause && (
              <span className={s.meta}>
                {report.spotify.blockedUntil ? "Cause" : "Last block"}: a 429 on{" "}
                <code className={s.code}>{report.spotify.blockCause.path}</code>{" "}
                sent by {report.spotify.blockCause.sourceLabel} at{" "}
                {new Date(report.spotify.blockCause.at).toLocaleString()}.
                Spotify asked to wait{" "}
                {formatDuration(report.spotify.blockCause.retryAfterMs)}.
              </span>
            )}
            <span className={s.meta}>
              {report.spotify.sentLastHour.toLocaleString()} requests in the
              last hour ({report.spotify.importLastHour.toLocaleString()} for
              imports), {report.spotify.sentLastDay.toLocaleString()} in the
              last 24 hours
            </span>
            {report.spotify.bySource.length > 0 && (
              <table className={s.table}>
                <thead>
                  <tr>
                    <th>Sent by</th>
                    <th>1 h</th>
                    <th>24 h</th>
                  </tr>
                </thead>
                <tbody>
                  {report.spotify.bySource.map((r) => (
                    <tr key={r.source}>
                      <td>{r.label}</td>
                      <td>{r.lastHour.toLocaleString()}</td>
                      <td>{r.lastDay.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {report.spotify.topPaths.length > 0 && (
              <span className={s.meta}>
                Top endpoints (24 h):{" "}
                {report.spotify.topPaths
                  .map((p) => `${p.path} ${p.count.toLocaleString()}`)
                  .join(", ")}
              </span>
            )}
            <span className={s.meta}>
              Counts start at the last server restart.
            </span>
          </section>
          <EntryList
            title="Jobs"
            entries={report.jobs}
            empty="No job has run since this was added."
          />
          <EntryList
            title="Play polling"
            entries={report.users}
            empty="No user has been polled since this was added."
          />
        </div>
      )}
    </TitleCard>
  );
}
