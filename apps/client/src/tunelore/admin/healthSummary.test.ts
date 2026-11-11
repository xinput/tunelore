import { describe, expect, it } from "vitest";

import type { HealthEntryDto, HealthReportDto } from "../types";
import { overallStatus, roughDuration, songsPerHour } from "./healthSummary";

const entry = (label: string, failuresInARow = 0): HealthEntryDto => ({
  key: label,
  label,
  lastRunAt: null,
  lastSuccessAt: null,
  lastError: null,
  lastErrorAt: null,
  failuresInARow,
  alerted: false,
  lastPausedAt: null,
  paused: false,
});

const report = (over: Partial<HealthReportDto> = {}): HealthReportDto => ({
  spotify: {
    blockedUntil: null,
    blockCause: null,
    sentLastHour: 0,
    sentLastDay: 0,
    bySource: [],
    topPaths: [],
  },
  import: {
    waitingPlays: 0,
    waitingTracks: 0,
    perDay: 2000,
    perHour: 84,
    usedLastHour: 0,
    usedLastDay: 0,
    tracksLastDay: 0,
    requestsPerTrack: 2,
    etaMs: null,
  },
  jobs: [entry("Release sync")],
  users: [entry("bob")],
  ...over,
});

describe("overallStatus", () => {
  it("is ok when nothing fails and Spotify is not blocked", () => {
    expect(overallStatus(report())).toEqual({
      tone: "ok",
      title: "Everything works",
    });
  });

  it("names failing jobs and users first", () => {
    const r = report({
      jobs: [entry("Release sync", 2), entry("Concert sync", 1)],
      users: [entry("bob", 3)],
    });
    expect(overallStatus(r)).toEqual({
      tone: "bad",
      title: "Failing: Release sync, Concert sync and 1 more",
    });
  });

  it("shows a Spotify block as paused", () => {
    const r = report();
    r.spotify.blockedUntil = "2026-11-11T16:40:00Z";
    expect(overallStatus(r).tone).toBe("paused");
  });
});

describe("roughDuration", () => {
  it("rounds to hours, then days", () => {
    expect(roughDuration(20 * 60_000)).toBe("less than an hour");
    expect(roughDuration(3.2 * 3_600_000)).toBe("about 3 hours");
    expect(roughDuration(108 * 3_600_000)).toBe("about 5 days");
  });
});

describe("songsPerHour", () => {
  it("divides the hourly budget by the requests per song", () => {
    expect(songsPerHour(report().import)).toBe(42);
  });
});
