import { describe, expect, it } from "vitest";

import { mixWeekly } from "../../../src/tunelore/weekly/mix";
import {
  normalizeText,
  trackKey,
} from "../../../src/tunelore/weekly/normalize";
import type {
  WeeklySource,
  WeeklyTrack,
} from "../../../src/tunelore/weekly/types";

function tracks(
  source: WeeklySource,
  n: number,
  prefix = source,
): WeeklyTrack[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `${prefix}-${i}`,
    uri: `spotify:track:${prefix}-${i}`,
    artistName: `${prefix} artist`,
    title: `${prefix} song ${i}`,
    source,
  }));
}

function empty(): Record<WeeklySource, WeeklyTrack[]> {
  return { release: [], top: [], recommendation: [], fallback: [] };
}

const CAPS = { total: 50, releasesCap: 15, topCap: 20 };

function countBySource(list: WeeklyTrack[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of list) out[t.source] = (out[t.source] ?? 0) + 1;
  return out;
}

describe("normalizeText", () => {
  it("strips case, accents, brackets and dash suffixes", () => {
    expect(normalizeText("Beyoncé")).toBe("beyonce");
    expect(normalizeText("Halo (Live) [2009 Remaster]")).toBe("halo");
    expect(normalizeText("Song - Remastered 2011")).toBe("song");
    expect(normalizeText("  AC/DC  ")).toBe("ac dc");
  });

  it("trackKey joins artist and title", () => {
    expect(trackKey("Beyoncé", "Halo (Live)")).toBe("beyonce|halo");
  });
});

describe("mixWeekly", () => {
  it("fills releases, top, recommendations, fallback in order up to total", () => {
    const result = mixWeekly(
      {
        release: tracks("release", 20),
        top: tracks("top", 25),
        recommendation: tracks("recommendation", 30),
        fallback: tracks("fallback", 10),
      },
      CAPS,
    );
    expect(result).toHaveLength(50);
    expect(countBySource(result)).toEqual({
      release: 15,
      top: 20,
      recommendation: 15,
    });
    expect(result[0]!.source).toBe("release");
    expect(result[15]!.source).toBe("top");
    expect(result[35]!.source).toBe("recommendation");
  });

  it("uses fallback when recommendations are short", () => {
    const result = mixWeekly(
      {
        release: tracks("release", 15),
        top: tracks("top", 20),
        recommendation: tracks("recommendation", 5),
        fallback: tracks("fallback", 20),
      },
      CAPS,
    );
    expect(countBySource(result)).toEqual({
      release: 15,
      top: 20,
      recommendation: 5,
      fallback: 10,
    });
  });

  it("lets recommendations fill slots that releases and top leave empty", () => {
    const result = mixWeekly(
      {
        ...empty(),
        release: tracks("release", 2),
        recommendation: tracks("recommendation", 60),
      },
      CAPS,
    );
    expect(countBySource(result)).toEqual({ release: 2, recommendation: 48 });
  });

  it("skips duplicates by id and by artist+title across sections", () => {
    const release = tracks("release", 1);
    const top: WeeklyTrack[] = [
      { ...release[0]!, source: "top" },
      ...tracks("top", 2),
    ];
    const recommendation: WeeklyTrack[] = [
      {
        ...top[1]!,
        id: "other-id",
        uri: "spotify:track:other-id",
        title: "TOP song 0 (Remastered)",
        source: "recommendation",
      },
      ...tracks("recommendation", 1),
    ];
    const result = mixWeekly(
      { ...empty(), release, top, recommendation },
      CAPS,
    );
    expect(result.map((t) => t.id)).toEqual([
      "release-0",
      "top-0",
      "top-1",
      "recommendation-0",
    ]);
  });

  it("does not count skipped duplicates against a cap", () => {
    const release = tracks("release", 1);
    const top = [
      { ...release[0]!, source: "top" as const },
      ...tracks("top", 3),
    ];
    const result = mixWeekly(
      { ...empty(), release, top },
      { total: 50, releasesCap: 15, topCap: 3 },
    );
    expect(countBySource(result)).toEqual({ release: 1, top: 3 });
  });

  it("respects caps of 0", () => {
    const result = mixWeekly(
      { ...empty(), release: tracks("release", 5), top: tracks("top", 5) },
      { total: 50, releasesCap: 0, topCap: 5 },
    );
    expect(countBySource(result)).toEqual({ top: 5 });
  });

  it("returns fewer than total when all sources are short", () => {
    const result = mixWeekly(
      {
        ...empty(),
        release: tracks("release", 1),
        top: tracks("top", 1),
        fallback: tracks("fallback", 1),
      },
      CAPS,
    );
    expect(result).toHaveLength(3);
  });
});
