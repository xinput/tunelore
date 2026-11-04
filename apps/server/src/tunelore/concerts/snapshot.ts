/**
 * Event snapshots: everything a concert page shows, kept after the provider
 * drops the event. Ported from Medialore `providers/eventim.py::normalize`,
 * `providers/setlistfm.py::metadata_from_setlists` and `app/concerts/snapshot.py`.
 */
import { normName } from "../events/eventim";
import type { TlEvent } from "../models";
import { offsetAt } from "../wrapped/period";
import { type ManualInput, probableSetlist } from "./manual";
import { parseSetlist, toIsoDate, type SfmSetlist } from "./setlistfm";
import { concertTitle } from "./text";
import type {
  ConcertEntry,
  ConcertEvent,
  ConcertArtist,
  Setlists,
} from "./types";

/** Event data as a provider gives it; `posterUrl` is the image to download. */
export type Snapshot = Omit<
  ConcertEvent,
  "posterId" | "posterSearchedAt" | "setlistsCheckedAt" | "setlistsLastUpdated"
> & { posterUrl: string | null };

/** Start time assumed for events whose provider gives only a date. */
const DEFAULT_TIME = "20:00";
/** A completed concert ends at 23:00 on its last day. */
const END_TIME = "23:00";
const DATE_RE = /^\d{4}-\d{2}-\d{2}/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function base(): Omit<
  Snapshot,
  | "key"
  | "source"
  | "sourceId"
  | "title"
  | "date"
  | "venueName"
  | "city"
  | "artists"
> {
  return {
    originalTitle: null,
    endDate: null,
    time: null,
    isFestival: false,
    hiddenVenues: [],
    country: "",
    lat: null,
    lon: null,
    setlistfmVenueId: "",
    tourName: "",
    ticketUrl: "",
    info: "",
    eventimListed: true,
    posterSourceUrl: "",
    posterUrl: null,
    setlists: {},
    sourceUrl: "",
  };
}

function parseCoord(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function songCount(raw: SfmSetlist): number {
  return (raw.sets?.set ?? []).reduce((n, s) => n + (s.song?.length ?? 0), 0);
}

/**
 * Sort key; the highest is the headliner. setlist.fm has no running order.
 * Support acts rarely have a tour of their own, while the headliner's tour is
 * often named after it. Song count only decides between acts that look alike.
 * (Setlist info is no help: headliner notes list the support.)
 */
export function headlinerRank(
  name: string,
  tour: string,
  songs: number,
): [boolean, boolean, number] {
  const namedInTour =
    Boolean(tour) && ` ${normName(tour)} `.includes(` ${normName(name)} `);
  return [namedInTour, Boolean(tour), songs];
}

function compareRank(
  a: [boolean, boolean, number],
  b: [boolean, boolean, number],
): number {
  for (let i = 0; i < 3; i++) {
    const x = Number(a[i]);
    const y = Number(b[i]);
    if (x !== y) return y - x;
  }
  return 0;
}

function rawRank(raw: SfmSetlist) {
  return headlinerRank(raw.artist.name, raw.tour?.name ?? "", songCount(raw));
}

/**
 * Snapshot of one venue and date from its setlists. `attendedOnly` keeps the
 * setlists of those acts only (setlist.fm attended import).
 */
export function fromSetlistfmBill(
  raws: SfmSetlist[],
  opts: { attendedOnly?: string[] } = {},
): Snapshot {
  // Array.sort is stable: ties keep the API order
  const ordered = [...raws].sort((a, b) => compareRank(rawRank(a), rawRank(b)));
  const headliner = ordered[0]!;
  const venue = headliner.venue;
  const city = venue.city ?? {};
  const tour = headliner.tour?.name ?? "";
  const date = toIsoDate(headliner.eventDate);
  const keep = opts.attendedOnly ? new Set(opts.attendedOnly) : null;
  const setlists: Setlists = {};
  for (const raw of ordered) {
    if (keep && !keep.has(raw.artist.name)) continue;
    setlists[raw.artist.name] ??= parseSetlist(raw);
  }
  const sourceId = `${venue.id}_${date}`;
  return {
    ...base(),
    key: `setlistfm:${sourceId}`,
    source: "setlistfm",
    sourceId,
    title: concertTitle(headliner.artist.name, tour, venue.name),
    date,
    venueName: venue.name ?? "",
    city: city.name ?? "",
    country: city.country?.code ?? "",
    lat: parseCoord(city.coords?.lat),
    lon: parseCoord(city.coords?.long),
    setlistfmVenueId: venue.id ?? "",
    artists: ordered.map((raw) => ({
      name: raw.artist.name,
      mbid: raw.artist.mbid ?? "",
      headliner: raw === headliner,
    })),
    tourName: tour,
    info: headliner.info ?? "",
    setlists,
  };
}

function eventimLink(link: string): string {
  if (!link) return "";
  return link.startsWith("http") ? link : `https://www.eventim.de${link}`;
}

/** Snapshot of an Eventim search-API product, or null without a date. */
export function fromEventimProduct(product: any): Snapshot | null {
  const live = product?.typeAttributes?.liveEntertainment ?? {};
  const start: string = live.startDate ?? "";
  if (!DATE_RE.test(start)) return null;
  const location = live.location ?? {};
  const geo = location.geoLocation ?? {};
  const link = eventimLink(product.link ?? "");
  const date = start.slice(0, 10);
  const end: string = live.endDate ?? "";
  const endDate =
    DATE_RE.test(end) && end.slice(0, 10) > date ? end.slice(0, 10) : null;
  const time = DATETIME_RE.test(start) ? start.slice(11, 16) : null;

  let names: string[] = (product.attractions ?? [])
    .map((a: any) => a?.name)
    .filter(Boolean);
  if (names.length === 0) names = [product.name ?? ""];
  const title: string = product.name || names[0]!;
  const festival = endDate !== null;
  // Festival products list the festival itself first ("Rock am Ring"), then
  // acts. A multi-day run named after the act ("koRn - EURO TOUR") keeps it.
  if (
    festival &&
    names.length > 1 &&
    !normName(title).startsWith(normName(names[0]!))
  ) {
    names = names.slice(1);
  }
  const image: string = product.imageUrl ?? "";
  const sourceId = String(product.productId);
  return {
    ...base(),
    key: `eventim:${sourceId}`,
    source: "eventim",
    sourceId,
    title,
    date,
    endDate,
    time,
    isFestival: festival,
    venueName: location.name ?? "",
    city: location.city ?? "",
    lat: parseCoord(geo.latitude ?? geo.lat),
    lon: parseCoord(geo.longitude ?? geo.lon ?? geo.lng),
    artists: names.map(
      (name, i): ConcertArtist => ({
        name,
        mbid: "",
        headliner: i === 0 && !festival,
      }),
    ),
    ticketUrl: link,
    posterSourceUrl: image,
    posterUrl: image || null,
  };
}

/** Eventim productId of a discovered event (`ev_<productId>_<artist>`). */
export function eventimProductId(eventId: string): string | null {
  return /^ev_([^_]+)_/.exec(eventId)?.[1] ?? null;
}

/** Snapshot of an event found by discovery ("I'm going"); Eventim only. */
export function fromTlEvent(e: TlEvent): Snapshot | null {
  const productId = e.provider === "eventim" ? eventimProductId(e.id) : null;
  if (!productId || !DATE_RE.test(e.datetime)) return null;
  const names = e.performers.length > 0 ? e.performers : [e.artistName];
  return {
    ...base(),
    key: `eventim:${productId}`,
    source: "eventim",
    sourceId: productId,
    title: e.eventName,
    date: e.datetime.slice(0, 10),
    time: DATETIME_RE.test(e.datetime) ? e.datetime.slice(11, 16) : null,
    venueName: e.venueName ?? "",
    city: e.venueCity ?? "",
    lat: e.venueLat,
    lon: e.venueLon,
    artists: names.map((name, i) => ({ name, mbid: "", headliner: i === 0 })),
    ticketUrl: e.ticketUrl ?? "",
    posterSourceUrl: e.thumbUrl ?? "",
    posterUrl: e.thumbUrl,
  };
}

/** Snapshot of a concert entered by hand; exactly one act is headliner. */
export function fromManual(input: ManualInput, key: string): Snapshot {
  const marked = input.artists.findIndex((a) => a.headliner);
  const head = marked === -1 ? 0 : marked;
  const setlists: Setlists = {};
  for (const p of input.probableSetlists ?? [])
    setlists[p.act] ??= probableSetlist(p);
  return {
    ...base(),
    key,
    source: "manual",
    sourceId: key.slice("manual:".length),
    title: input.title,
    date: input.date,
    endDate:
      input.endDate && input.endDate !== input.date ? input.endDate : null,
    isFestival: input.isFestival,
    venueName: input.venueName,
    city: input.city,
    artists: input.artists.map((a, i) => ({
      name: a.name,
      mbid: "",
      headliner: i === head,
    })),
    eventimListed: false,
    sourceUrl: input.sourceUrl ?? "",
    setlists,
  };
}

/** Instant of a local wall-clock date and time in `tz`. */
export function localInstant(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y!, m! - 1, d!, hh!, mm!);
  const first = guess - offsetAt(new Date(guess), tz);
  // The offset at the result can differ from the one at the guess (DST).
  return new Date(guess - offsetAt(new Date(first), tz));
}

/** Local calendar date (YYYY-MM-DD) of an instant in `tz`. */
export function localDate(at: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** Start of the event; 20:00 local when the provider gave no time. */
export function startsAt(
  e: Pick<ConcertEvent, "date" | "time">,
  tz: string,
): Date {
  return localInstant(e.date, e.time ?? DEFAULT_TIME, tz);
}

/** Last day of the event. */
export function lastDay(e: Pick<ConcertEvent, "date" | "endDate">): string {
  return e.endDate ?? e.date;
}

/**
 * The entry a new tracking starts with: a past show is completed, from its
 * start to 23:00 on its last day; an upcoming one is planned, without dates.
 */
export function defaultEntry(
  e: Pick<ConcertEvent, "date" | "endDate" | "time">,
  now: Date,
  tz: string,
): Pick<ConcertEntry, "status" | "startDate" | "endDate"> {
  if (lastDay(e) >= localDate(now, tz)) {
    return { status: "planning", startDate: null, endDate: null };
  }
  return {
    status: "completed",
    startDate: startsAt(e, tz),
    endDate: localInstant(lastDay(e), END_TIME, tz),
  };
}
