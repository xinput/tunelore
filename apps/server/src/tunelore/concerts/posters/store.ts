/**
 * Concert posters stored as WebP in Mongo. Eventim drops a product (and maybe
 * its image) after the event, so posters are copied when a concert is
 * tracked. Only a few known image paths are fetched (Eventim, Deezer artist
 * pictures, the configured degoog image proxy), which keeps this from
 * becoming a way to make the server fetch arbitrary URLs.
 * Ported from Medialore `app/concerts/posters.py`.
 */
import { isValidObjectId, Types } from "mongoose";
import sharp from "sharp";

import { logger } from "../../../tools/logger";
import { ConcertEventModel, ConcertPosterModel } from "../../models";
import { concertsEnv } from "../env";
import type { ConcertPoster } from "../types";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_SIDE = 1200;
const TIMEOUT_MS = 10_000;
/** (host, path prefix) pairs that may be fetched over https. */
const ALLOWED_SOURCES: [string, string][] = [
  ["www.eventim.de", "/obj/"],
  ["cdn-images.dzcdn.net", "/images/artist/"],
  ["e-cdns-images.dzcdn.net", "/images/artist/"],
];
const DEGOOG_PROXY_PATH = "/api/proxy/image";

export class PosterError extends Error {
  override name = "PosterError";
}

export type Webp = { data: Buffer; width: number; height: number };

/** WebP, rotated by EXIF, longest side at most 1200 px (never enlarged). */
export async function toWebp(input: Buffer): Promise<Webp> {
  try {
    const { data, info } = await sharp(input, { limitInputPixels: 100_000_000 })
      .rotate()
      .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch (e) {
    throw new PosterError(`not a readable image: ${(e as Error).message}`);
  }
}

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** Host names that resolve inside the server's network. */
const INTERNAL_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".lan",
  ".home",
  ".home.arpa",
  ".intranet",
  ".corp",
];

/**
 * The image behind a degoog proxy URL: https on the default port, no
 * credentials, and a public DNS name. IP literals, single-label names (Docker
 * service names like "mongo") and internal suffixes are refused, so degoog
 * cannot be made to fetch the server's network for us.
 */
function isPublicImageUrl(target: string, degoog: URL): boolean {
  const t = parse(target);
  if (!t || t.protocol !== "https:" || t.port || t.username || t.password)
    return false;
  const host = t.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") || host.startsWith("[")) return false;
  // The URL parser has already normalised IPv4 forms like 0x7f.1
  if (/^[\d.]+$/.test(host)) return false;
  if (host === degoog.hostname.toLowerCase()) return false;
  return !INTERNAL_SUFFIXES.some((s) => `.${host}`.endsWith(s));
}

export function isAllowedPosterUrl(
  url: string,
  degoogUrl: string | undefined = concertsEnv().degoogUrl,
): boolean {
  const u = parse(url);
  if (!u) return false;
  const degoog = degoogUrl ? parse(degoogUrl) : null;
  if (degoog && u.protocol === degoog.protocol && u.host === degoog.host) {
    // degoog fetches the `url` parameter, so that target is checked too
    const targets = u.searchParams.getAll("url");
    return (
      u.pathname === DEGOOG_PROXY_PATH &&
      targets.length === 1 &&
      isPublicImageUrl(targets[0]!, degoog)
    );
  }
  return (
    u.protocol === "https:" &&
    ALLOWED_SOURCES.some(
      ([host, prefix]) => u.hostname === host && u.pathname.startsWith(prefix),
    )
  );
}

async function readLimited(res: Response): Promise<Buffer> {
  const declared = Number(res.headers.get("content-length"));
  if (declared > MAX_UPLOAD_BYTES)
    throw new PosterError("image larger than 10 MB");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    size += chunk.length;
    if (size > MAX_UPLOAD_BYTES)
      throw new PosterError("image larger than 10 MB");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The image bytes behind an allowlisted URL. */
export async function downloadPoster(url: string): Promise<Buffer> {
  if (!isAllowedPosterUrl(url))
    throw new PosterError(`host or path not allowed: ${url}`);
  let res: Response;
  try {
    res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new PosterError(`download failed: ${(e as Error).message}`);
  }
  if (res.status !== 200) throw new PosterError(`HTTP ${res.status}`);
  if (!(res.headers.get("content-type") ?? "").startsWith("image/")) {
    throw new PosterError("not an image");
  }
  return readLimited(res);
}

/**
 * Store a new poster for the event; the old one is removed. Automatic saves
 * pass the poster the event had when they started (null = none): if it has
 * another one by now, a user picked it and it stays.
 */
export async function savePoster(
  key: string,
  webp: Webp,
  sourceUrl: string,
  replaces?: Types.ObjectId | null,
): Promise<void> {
  const poster = await ConcertPosterModel.create({
    ...webp,
    updatedAt: new Date(),
  });
  const old = await ConcertEventModel.findOneAndUpdate(
    { key, ...(replaces === undefined ? {} : { posterId: replaces }) },
    { $set: { posterId: poster._id, posterSourceUrl: sourceUrl } },
  ).lean();
  if (!old) {
    await ConcertPosterModel.deleteOne({ _id: poster._id });
    return;
  }
  if (old.posterId) await ConcertPosterModel.deleteOne({ _id: old.posterId });
}

export async function readPoster(id: string): Promise<ConcertPoster | null> {
  if (!isValidObjectId(id)) return null;
  return ConcertPosterModel.findById(
    new Types.ObjectId(id),
  ).lean<ConcertPoster>();
}

/**
 * Download, convert and store a poster; false on any problem. Never throws:
 * the concert is tracked either way and the poster can be retried later.
 * `accept(width, height)` can reject an image (wrong shape) before it is stored;
 * `replaces` is for automatic saves, see savePoster.
 */
export async function storePosterFromUrl(
  key: string,
  url: string,
  {
    accept,
    replaces,
  }: {
    accept?: (width: number, height: number) => boolean;
    replaces?: Types.ObjectId | null;
  } = {},
): Promise<boolean> {
  try {
    const webp = await toWebp(await downloadPoster(url));
    if (accept && !accept(webp.width, webp.height)) return false;
    await savePoster(key, webp, url, replaces);
    return true;
  } catch (e) {
    logger.warn(`[tunelore] Concert poster ${url}: ${(e as Error).message}`);
    return false;
  }
}
