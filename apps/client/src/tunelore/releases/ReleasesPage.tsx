import { Check } from "@mui/icons-material";
import { Button, Chip } from "@mui/material";
import { useMemo, useState } from "react";

import Loader from "../../components/Loader";
import { tuneloreApi } from "../api";
import MonthGroups from "../common/MonthGroups";
import RadarEmpty from "../common/RadarEmpty";
import RadarPage from "../common/RadarPage";
import { useTuneloreFeed } from "../common/useTuneloreFeed";
import type { ReleaseType } from "../types";
import ReleaseRow from "./ReleaseRow";

import s from "./index.module.css";

type Sort = "newest" | "plays";
type Source = "followed" | "played";

const TYPES: { value: ReleaseType; label: string }[] = [
  { value: "album", label: "Album" },
  { value: "single", label: "Single" },
  { value: "ep", label: "EP" },
];
const SOURCES: { value: Source; label: string }[] = [
  { value: "followed", label: "Followed" },
  { value: "played", label: "Played" },
];

function toggle<T>(set: Set<T>, value: T) {
  const next = new Set(set);
  if (next.has(value)) {
    next.delete(value);
  } else {
    next.add(value);
  }
  return next;
}

export default function ReleasesPage() {
  const {
    data: releases,
    error,
    reload,
  } = useTuneloreFeed(tuneloreApi.releases);
  const [sort, setSort] = useState<Sort>("newest");
  const [types, setTypes] = useState<Set<ReleaseType>>(
    new Set(["album", "single", "ep"]),
  );
  const [sources, setSources] = useState<Set<Source>>(
    new Set(["followed", "played"]),
  );

  const visible = useMemo(() => {
    if (!releases) {
      return [];
    }
    const filtered = releases.filter(
      (r) =>
        types.has(r.type) &&
        ((!r.reasons.followed &&
          r.reasons.plays === 0 &&
          sources.size === SOURCES.length) ||
          (r.reasons.followed && sources.has("followed")) ||
          (r.reasons.plays > 0 && sources.has("played"))),
    );
    if (sort === "plays") {
      return [...filtered].sort(
        (a, b) =>
          b.reasons.plays - a.reasons.plays ||
          b.releaseDate.localeCompare(a.releaseDate),
      );
    }
    return filtered;
  }, [releases, sort, types, sources]);

  const toolbar = (
    <div className={s.toolbar}>
      <div className={s.chips} role="group" aria-label="Sort">
        {(
          [
            ["newest", "Newest"],
            ["plays", "Most played"],
          ] as const
        ).map(([value, label]) => (
          <Chip
            key={value}
            label={label}
            color={sort === value ? "primary" : "default"}
            variant={sort === value ? "filled" : "outlined"}
            aria-pressed={sort === value}
            onClick={() => setSort(value)}
          />
        ))}
      </div>
      <div className={s.chips}>
        {TYPES.map((t) => (
          <Chip
            key={t.value}
            size="small"
            label={t.label}
            variant="outlined"
            color={types.has(t.value) ? "primary" : "default"}
            aria-pressed={types.has(t.value)}
            icon={types.has(t.value) ? <Check fontSize="small" /> : undefined}
            onClick={() => setTypes(toggle(types, t.value))}
          />
        ))}
      </div>
      <div className={s.chips}>
        {SOURCES.map((t) => (
          <Chip
            key={t.value}
            size="small"
            label={t.label}
            variant="outlined"
            color={sources.has(t.value) ? "primary" : "default"}
            aria-pressed={sources.has(t.value)}
            icon={sources.has(t.value) ? <Check fontSize="small" /> : undefined}
            onClick={() => setSources(toggle(sources, t.value))}
          />
        ))}
      </div>
    </div>
  );

  return (
    <RadarPage
      title="Releases"
      subtitle="New releases from artists you follow or play">
      {releases && toolbar}
      {!releases && !error && <Loader />}
      {error && (
        <RadarEmpty
          text="Could not load releases."
          action={<Button onClick={reload}>Retry</Button>}
        />
      )}
      {releases && releases.length === 0 && (
        <RadarEmpty text="Nothing yet. Tunelore checks for new releases every day." />
      )}
      {releases && releases.length > 0 && visible.length === 0 && (
        <RadarEmpty text="No release matches these filters." />
      )}
      {sort === "newest" ? (
        <MonthGroups items={visible} date={(r) => r.releaseDate}>
          {(r) => <ReleaseRow key={r.id} release={r} />}
        </MonthGroups>
      ) : (
        visible.map((r) => <ReleaseRow key={r.id} release={r} />)
      )}
    </RadarPage>
  );
}
