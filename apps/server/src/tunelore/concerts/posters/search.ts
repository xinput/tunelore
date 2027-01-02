/**
 * Find posters for concerts that came without one (setlist.fm imports, lost
 * files). Search hits on the configured degoog instance are noisy (merch,
 * fan photos, other years), so a hit is only taken automatically when its
 * title names the act, the year and the tour, venue or city. Otherwise the
 * act's Deezer artist picture is used. The detail page offers every
 * candidate to pick from by hand. Ported from Medialore `app/concerts/artwork.py`.
 */
import { logger } from "../../../tools/logger";
import { normName } from "../../events/eventim";
import { ConcertEventModel, ConcertPosterModel } from "../../models";
import { concertsEnv } from "../env";
import type { ConcertEvent } from "../types";
import { isAllowedPosterUrl, storePosterFromUrl } from "./store";

const TIMEOUT_MS = 15_000;
const DEEZER_SEARCH_URL = "https://api.deezer.com/search/artist";
const MAX_CANDIDATES = 12;
/** Downloads tried before giving up on the auto pick. */
const MAX_AUTO_TRIES = 3;
/** Concert posters are portrait or square; wider images are photos or banners. */
const MIN_POSTER_RATIO = 0.95;
const NOT_POSTER_RE =
  /\b(t[\s-]?shirt|tee|hoodie|longsleeve|vinyl|lp|cd|ticket|tickets|cap|beanie|mug|tasse|sticker|signed)\b/i;
const POSTER_RE = /\b(poster|plakat|admat|flyer|tour|tournee)\b/i;
const SHOP_HOSTS = [
  "etsy",
  "redbubble",
  "ebay",
  "amazon",
  "teepublic",
  "society6",
];

export type PosterCandidate = {
  /** The image that is stored when picked. */
  imageUrl: string;
  /** What the picker shows. */
  thumbnail: string;
  title: string;
  pageUrl: string;
  score: number;
};

type Event = Pick<
  ConcertEvent,
  | "key"
  | "title"
  | "originalTitle"
  | "date"
  | "venueName"
  | "city"
  | "tourName"
  | "artists"
  | "posterSourceUrl"
>;

export function headliner(e: Pick<ConcertEvent, "artists">): string {
  return (e.artists.find((a) => a.headliner) ?? e.artists[0])?.name ?? "";
}

/** A festival the user named by hand: its poster names the festival, not an act. */
function festivalName(e: Event): string | null {
  return e.originalTitle ? e.title : null;
}

/** Who a poster must name: the named festival, else the headliner. */
function subject(e: Event): string {
  return festivalName(e) ?? headliner(e);
}

function words(text: string): string {
  return ` ${normName(text).replace(/[^0-9a-z]+/g, " ")} `;
}

function has(haystack: string, needle: string): boolean {
  const n = words(needle).trim();
  return Boolean(n) && haystack.includes(` ${n} `);
}

function year(e: Pick<ConcertEvent, "date">): string {
  return e.date.slice(0, 4);
}

function cityName(e: Pick<ConcertEvent, "city">): string {
  return (e.city ?? "").split("/")[0] ?? "";
}

/** Image search queries, most specific first. */
export function queries(e: Event): string[] {
  const festival = festivalName(e);
  if (festival) {
    const withYear = festival.includes(year(e)) ? "" : ` ${year(e)}`;
    return [`"${festival}"${withYear} poster`];
  }
  const artist = headliner(e);
  if (!artist) return [];
  const out: string[] = [];
  if (e.tourName) out.push(`"${artist}" ${e.tourName} ${year(e)} poster`);
  out.push(`"${artist}" ${e.city} ${year(e)} poster`);
  return out;
}

/** Points for a hit; null when it cannot be this event's poster. */
function score(e: Event, title: string, pageUrl: string): number | null {
  const w = words(title);
  if (!has(w, subject(e)) || NOT_POSTER_RE.test(title)) return null;
  if (SHOP_HOSTS.some((shop) => pageUrl.includes(shop))) return null;
  let points = 0;
  if (has(w, year(e))) points += 3;
  if (e.tourName && has(w, e.tourName)) points += 3;
  if (has(w, e.venueName)) points += 2;
  if (has(w, cityName(e))) points += 2;
  if (POSTER_RE.test(title)) points += 1;
  return points;
}

/** True when a hit's title names the year and the tour, venue or city. */
export function isConfident(e: Event, title: string): boolean {
  const w = words(title);
  if (festivalName(e)) return has(w, year(e));
  const place =
    (Boolean(e.tourName) && has(w, e.tourName)) ||
    has(w, e.venueName) ||
    has(w, cityName(e));
  return has(w, year(e)) && place;
}

/** Called when a provider fails, to tell an outage from an empty result. */
type OnError = () => void;

async function degoogImages(
  base: string,
  query: string,
  onError?: OnError,
): Promise<any[]> {
  try {
    const url = new URL(`${base}/api/search`);
    url.searchParams.set("q", query);
    url.searchParams.set("type", "images");
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data: any = await res.json();
    return Array.isArray(data?.results) ? data.results : [];
  } catch (e) {
    logger.warn(
      `[tunelore] Poster search ${JSON.stringify(query)} failed: ${(e as Error).message}`,
    );
    onError?.();
    return [];
  }
}

/** The original URL behind a degoog /api/proxy/image URL. */
function proxiedUrl(proxyUrl: string): string {
  try {
    return new URL(proxyUrl).searchParams.get("url") ?? "";
  } catch {
    return "";
  }
}

/**
 * The image URL a Brave thumbnail was made from, or "". The path is
 * /<sig>/<option>:.../<option>:.../<base64url of the source, split by slashes>.
 */
export function decodeBraveSource(thumbnailUrl: string): string {
  let u: URL;
  try {
    u = new URL(thumbnailUrl);
  } catch {
    return "";
  }
  if (u.hostname !== "imgs.search.brave.com") return "";
  const segments = u.pathname.replace(/^\/+|\/+$/g, "").split("/");
  let last = -1;
  segments.forEach((s, i) => {
    if (s.includes(":")) last = i;
  });
  if (last < 0) return "";
  const encoded = segments.slice(last + 1).join("");
  if (!/^[A-Za-z0-9_-]*$/.test(encoded)) return "";
  return Buffer.from(encoded, "base64url").toString("utf8");
}

/**
 * (image, thumbnail) of a hit, both absolute. degoog sometimes pairs a hit's
 * thumbnail with another hit's full image. The thumbnail is what the user
 * sees, so when the full image is not the one the thumbnail was made from,
 * the thumbnail is downloaded instead.
 */
function hitImages(base: string, hit: any): [string, string] {
  const abs = (v: unknown) =>
    typeof v === "string" && v ? new URL(v, `${base}/`).toString() : "";
  const image = abs(hit?.imageUrl);
  const thumb = abs(hit?.thumbnail);
  if (!thumb) return [image, image];
  const source = decodeBraveSource(proxiedUrl(thumb));
  if (!image || (source && source !== proxiedUrl(image))) return [thumb, thumb];
  return [image, thumb];
}

/** Poster candidates from the web, best first; none without degoog. */
export async function posterCandidates(
  e: Event,
  onError?: OnError,
): Promise<PosterCandidate[]> {
  const base = concertsEnv().degoogUrl;
  if (!base) return [];
  const found = new Map<string, PosterCandidate>();
  for (const q of queries(e)) {
    for (const hit of await degoogImages(base, q, onError)) {
      const [imageUrl, thumbnail] = hitImages(base, hit);
      if (
        !imageUrl ||
        found.has(imageUrl) ||
        !isAllowedPosterUrl(imageUrl, base)
      )
        continue;
      const title = typeof hit?.title === "string" ? hit.title : "";
      const pageUrl = typeof hit?.url === "string" ? hit.url : "";
      const points = score(e, title, pageUrl);
      if (points === null) continue;
      found.set(imageUrl, {
        imageUrl,
        thumbnail,
        title,
        pageUrl,
        score: points,
      });
    }
  }
  return [...found.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_CANDIDATES);
}

/** The act's Deezer picture (exact name, most fans), or "". */
export async function deezerPicture(
  name: string,
  onError?: OnError,
): Promise<string> {
  if (!name) return "";
  try {
    const url = new URL(DEEZER_SEARCH_URL);
    url.searchParams.set("q", name);
    url.searchParams.set("limit", "10");
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data: any = await res.json();
    const key = normName(name);
    const matches = (Array.isArray(data?.data) ? data.data : []).filter(
      (a: any) => normName(a?.name ?? "") === key,
    );
    if (matches.length === 0) return "";
    const best = matches.reduce((a: any, b: any) =>
      (b.nb_fan ?? 0) > (a.nb_fan ?? 0) ? b : a,
    );
    const pic: string = best.picture_xl ?? "";
    // Deezer's placeholder for acts without a picture has an empty hash
    return pic.includes("/artist//") ? "" : pic;
  } catch (e) {
    logger.warn(
      `[tunelore] Deezer artist search ${JSON.stringify(name)} failed: ${(e as Error).message}`,
    );
    onError?.();
    return "";
  }
}

/** Candidates for the picker: the headliner's picture first, then web hits. */
export async function pickerCandidates(e: Event): Promise<PosterCandidate[]> {
  const [web, picture] = await Promise.all([
    posterCandidates(e),
    deezerPicture(headliner(e)),
  ]);
  if (!picture) return web;
  return [
    {
      imageUrl: picture,
      thumbnail: picture,
      title: `${headliner(e)} (artist picture)`,
      pageUrl: "",
      score: Number.POSITIVE_INFINITY,
    },
    ...web,
  ];
}

type PosterSource = "eventim" | "degoog" | "deezer" | "none";

const posterShaped = (w: number, h: number) => h >= w * MIN_POSTER_RATIO;

/**
 * Find and store a poster for an event without one: the Eventim image, a
 * confident web hit, else the headliner's Deezer picture. Searched once,
 * unless a search failed: then the next run tries again.
 */
export async function findPoster(e: Event, now: Date): Promise<PosterSource> {
  await ConcertEventModel.updateOne(
    { key: e.key },
    { $set: { posterSearchedAt: now } },
  );
  let failed = false;
  const source = await searchAndStore(e, () => {
    failed = true;
  });
  if (source === "none" && failed) {
    await ConcertEventModel.updateOne(
      { key: e.key },
      { $set: { posterSearchedAt: null } },
    );
  }
  return source;
}

async function searchAndStore(
  e: Event,
  onError: OnError,
): Promise<PosterSource> {
  // A poster the user picks during the search stays
  const replaces = null;
  if (
    e.posterSourceUrl &&
    (await storePosterFromUrl(e.key, e.posterSourceUrl, { replaces }))
  ) {
    return "eventim";
  }
  const confident = (await posterCandidates(e, onError)).filter((c) =>
    isConfident(e, c.title),
  );
  for (const c of confident.slice(0, MAX_AUTO_TRIES)) {
    const opts = { accept: posterShaped, replaces };
    if (await storePosterFromUrl(e.key, c.imageUrl, opts)) return "degoog";
  }
  if (festivalName(e)) return "none";
  const picture = await deezerPicture(headliner(e), onError);
  if (picture && (await storePosterFromUrl(e.key, picture, { replaces })))
    return "deezer";
  return "none";
}

/**
 * Events whose poster document is gone: Eventim images are downloaded again,
 * the others go back to the poster search.
 */
async function repairMissing(): Promise<number> {
  const withPoster = await ConcertEventModel.find(
    { posterId: { $ne: null } },
    { key: 1, posterId: 1, posterSourceUrl: 1 },
  ).lean();
  const ids = withPoster.map((e) => e.posterId);
  const present = new Set(
    (
      await ConcertPosterModel.find({ _id: { $in: ids } }, { _id: 1 }).lean()
    ).map((p) => String(p._id)),
  );
  let repaired = 0;
  for (const e of withPoster) {
    if (present.has(String(e.posterId))) continue;
    repaired++;
    const source = e.posterSourceUrl;
    if (
      source &&
      isEventimImage(source) &&
      (await storePosterFromUrl(e.key, source, { replaces: e.posterId }))
    )
      continue;
    await ConcertEventModel.updateOne(
      { key: e.key, posterId: e.posterId },
      { $set: { posterId: null, posterSearchedAt: null, posterSourceUrl: "" } },
    );
  }
  return repaired;
}

function isEventimImage(url: string): boolean {
  try {
    return new URL(url).hostname === "www.eventim.de";
  } catch {
    return false;
  }
}

/** Nightly: repair lost posters, then search posters for up to `limit` events. */
export async function runPosterJob(
  limit = 40,
  now = new Date(),
): Promise<{ repaired: number; found: number }> {
  const repaired = await repairMissing();
  const todo = await ConcertEventModel.find({
    posterId: null,
    posterSearchedAt: null,
  })
    .sort({ _id: 1 })
    .limit(limit)
    .lean<ConcertEvent[]>();
  let found = 0;
  for (const e of todo) {
    if ((await findPoster(e, now)) !== "none") found++;
  }
  return { repaired, found };
}
