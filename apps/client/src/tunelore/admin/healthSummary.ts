import type { HealthReportDto, ImportStatusDto } from "../types";

export type Tone = "ok" | "paused" | "bad";

/** One line on top of the Health card: the worst thing going on. */
export function overallStatus(report: HealthReportDto): {
  tone: Tone;
  title: string;
} {
  const failing = [...report.jobs, ...report.users].filter(
    (e) => e.failuresInARow > 0,
  );
  if (failing.length > 0) {
    const names = failing.map((e) => e.label);
    const shown = names.slice(0, 2).join(", ");
    const more = names.length > 2 ? ` and ${names.length - 2} more` : "";
    return { tone: "bad", title: `Failing: ${shown}${more}` };
  }
  if (report.spotify.blockedUntil) {
    const until = new Date(report.spotify.blockedUntil).toLocaleString([], {
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
    return { tone: "paused", title: `Spotify paused until ${until}` };
  }
  return { tone: "ok", title: "Everything works" };
}

/** "about 3 hours", "about 4 days". */
export function roughDuration(ms: number): string {
  const hours = ms / 3_600_000;
  if (hours < 1) return "less than an hour";
  if (hours < 36) {
    const h = Math.round(hours);
    return `about ${h} ${h === 1 ? "hour" : "hours"}`;
  }
  const d = Math.round(hours / 24);
  return `about ${d} days`;
}

/** Songs the import looks up per hour at the current budget. */
export function songsPerHour(status: ImportStatusDto): number {
  return Math.max(1, Math.floor(status.perHour / status.requestsPerTrack));
}
