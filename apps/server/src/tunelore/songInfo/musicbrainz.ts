import type { TlSongInfo } from "../models";
import { getJson, realSleep, type Sleep } from "./http";
import type { SongQuery } from "./lrclib";
import { sameTitle, sameVersion, searchTitle } from "./titles";

const API_URL = "https://musicbrainz.org/ws/2";
/** MusicBrainz allows one request per second per client. */
const GAP_MS = 1100;
/** A recording this many seconds longer or shorter is another version. */
const DURATION_TOLERANCE_MS = 5000;

type Credit = { name: string };
type Relation = {
  "target-type": string;
  type: string;
  attributes?: string[];
  artist?: Credit;
  url?: { resource: string };
  work?: { id: string; title: string; relations?: Relation[] };
};

export type MbSearchRecording = {
  id: string;
  title: string;
  length?: number | null;
  video?: boolean | null;
  disambiguation?: string;
  releases?: { title: string }[];
};

type MbRecording = { id: string; relations?: Relation[] };

let nextSlot = 0;

/** Waits for this client's next free MusicBrainz slot (one per GAP_MS). */
async function rateGate(sleep: Sleep, now: () => number): Promise<void> {
  const at = Math.max(now(), nextSlot);
  nextSlot = at + GAP_MS;
  const wait = at - now();
  if (wait > 0) await sleep(wait);
}

/** For tests: forget the last request time. */
export function resetRateGate(): void {
  nextSlot = 0;
}

type Opts = { sleep?: Sleep; now?: () => number };

async function mbGet<T>(path: string, opts: Opts): Promise<T | null> {
  return getJson<T>("MusicBrainz", `${API_URL}${path}`, {
    sleep: opts.sleep,
    beforeAttempt: () =>
      rateGate(opts.sleep ?? realSleep, opts.now ?? Date.now),
  });
}

/** Lucene phrase: quotes and backslashes escaped. */
const phrase = (s: string) => `"${s.replace(/["\\]/g, (c) => `\\${c}`)}"`;

/**
 * The search result that is this Spotify track: same title, no video, no
 * live/demo/remix version unless the Spotify title is one, and within a few
 * seconds of its length. Among those, the recording on the most releases
 * wins, since that is the canonical studio recording compilations reuse.
 * The search score is no help: it is relative to the best hit, and a recording
 * on many releases scores low ("Live Forever": 57, behind live and demo takes).
 */
export function pickRecording(
  spotifyTitle: string,
  durationMs: number,
  results: MbSearchRecording[],
): MbSearchRecording | undefined {
  return results
    .filter(
      (r) =>
        !r.video &&
        sameTitle(spotifyTitle, r.title) &&
        sameVersion(spotifyTitle, r.title, r.disambiguation) &&
        r.length != null &&
        Math.abs(r.length - durationMs) <= DURATION_TOLERANCE_MS,
    )
    .sort(
      (a, b) =>
        (b.releases?.length ?? 0) - (a.releases?.length ?? 0) ||
        Math.abs(a.length! - durationMs) - Math.abs(b.length! - durationMs),
    )[0];
}

async function search(
  q: SongQuery,
  withAlbum: boolean,
  opts: Opts,
): Promise<MbSearchRecording | undefined> {
  const parts = [
    `recording:${phrase(searchTitle(q.title))}`,
    `artist:${phrase(q.artist)}`,
    "video:false",
  ];
  if (withAlbum) parts.push(`release:${phrase(searchTitle(q.album))}`);
  const params = new URLSearchParams({
    query: parts.join(" AND "),
    fmt: "json",
    limit: "100",
  });
  const body = await mbGet<{ recordings?: MbSearchRecording[] }>(
    `/recording?${params.toString()}`,
    opts,
  );
  return pickRecording(q.title, q.durationMs, body?.recordings ?? []);
}

const ROLE_ORDER = [
  "Written by",
  "Composed by",
  "Lyrics by",
  "Produced by",
  "Performed by",
  "Arranged by",
  "Mixed by",
  "Engineered by",
  "Mastered by",
] as const;
type Role = (typeof ROLE_ORDER)[number];

const WORK_ROLES: Record<string, Role> = {
  writer: "Written by",
  composer: "Composed by",
  lyricist: "Lyrics by",
};
const RECORDING_ROLES: Record<string, Role> = {
  producer: "Produced by",
  instrument: "Performed by",
  vocal: "Performed by",
  performer: "Performed by",
  arranger: "Arranged by",
  "instrument arranger": "Arranged by",
  "vocal arranger": "Arranged by",
  mix: "Mixed by",
  engineer: "Engineered by",
  recording: "Engineered by",
  mastering: "Mastered by",
};

/** What a performer did: "guitar, piano" or "background vocals". */
function performance(rel: Relation): string | undefined {
  const attrs = (rel.attributes ?? []).filter(
    (a) => !["additional", "guest", "solo", "assistant"].includes(a),
  );
  if (rel.type === "vocal") return attrs.length ? attrs.join(", ") : "vocals";
  if (rel.type === "instrument") return attrs.join(", ") || undefined;
  return undefined;
}

/**
 * Credits grouped by role, in a fixed order: writers from the work, the rest
 * from the recording. A person with several instruments is listed once.
 */
export function creditsFrom(recording: MbRecording): TlSongInfo["credits"] {
  const groups = new Map<Role, Map<string, Set<string>>>();
  const add = (role: Role, name: string, detail?: string) => {
    const people = groups.get(role) ?? new Map<string, Set<string>>();
    groups.set(role, people);
    const details = people.get(name) ?? new Set<string>();
    people.set(name, details);
    if (detail) details.add(detail);
  };

  for (const rel of recording.relations ?? []) {
    if (rel["target-type"] === "work") {
      for (const w of rel.work?.relations ?? []) {
        const role = WORK_ROLES[w.type];
        if (role && w.artist) add(role, w.artist.name);
      }
      continue;
    }
    if (rel["target-type"] !== "artist" || !rel.artist) continue;
    const role = RECORDING_ROLES[rel.type];
    if (role) add(role, rel.artist.name, performance(rel));
  }

  return ROLE_ORDER.filter((role) => groups.has(role)).map((role) => ({
    role,
    people: [...groups.get(role)!].map(([name, details]) =>
      details.size ? { name, detail: [...details].join(", ") } : { name },
    ),
  }));
}

/** Wikidata item of the song (the work), e.g. "Q1750699". */
export function wikidataIdFrom(recording: MbRecording): string | null {
  for (const rel of recording.relations ?? []) {
    for (const w of rel.work?.relations ?? []) {
      const m = w.url?.resource.match(/wikidata\.org\/wiki\/(Q\d+)/);
      if (w.type === "wikidata" && m) return m[1]!;
    }
  }
  return null;
}

export type MbSong = {
  mbid: string;
  credits: TlSongInfo["credits"];
  wikidataId: string | null;
};

/**
 * The song on MusicBrainz: searched with the album first (it separates the
 * studio recording from the many live ones), then without it.
 */
export async function findSong(
  q: SongQuery,
  opts: Opts = {},
): Promise<MbSong | null> {
  const found = (await search(q, true, opts)) ?? (await search(q, false, opts));
  if (!found) return null;
  const inc = "artist-credits+artist-rels+work-rels+work-level-rels+url-rels";
  const recording = await mbGet<MbRecording>(
    `/recording/${found.id}?inc=${inc}&fmt=json`,
    opts,
  );
  if (!recording) return null;
  return {
    mbid: recording.id,
    credits: creditsFrom(recording),
    wikidataId: wikidataIdFrom(recording),
  };
}
