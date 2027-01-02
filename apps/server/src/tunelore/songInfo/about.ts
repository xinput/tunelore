import type { TlSongInfo } from "../models";
import { getJson, SourceError, type Sleep } from "./http";

type Opts = { sleep?: Sleep };

/** The English Wikipedia summary of a Wikidata item, if it has an article. */
export async function aboutFromWikipedia(
  wikidataId: string,
  opts: Opts = {},
): Promise<TlSongInfo["about"]> {
  const links = new URL("https://www.wikidata.org/w/api.php");
  links.search = new URLSearchParams({
    action: "wbgetentities",
    ids: wikidataId,
    props: "sitelinks",
    sitefilter: "enwiki",
    format: "json",
  }).toString();
  const entity = await getJson<{
    entities?: Record<string, { sitelinks?: { enwiki?: { title: string } } }>;
  }>("Wikidata", links, opts);
  const title = entity?.entities?.[wikidataId]?.sitelinks?.enwiki?.title;
  if (!title) return null;

  const summary = await getJson<{
    type?: string;
    extract?: string;
    content_urls?: { desktop?: { page?: string } };
  }>(
    "Wikipedia",
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
      title.replace(/ /g, "_"),
    )}`,
    opts,
  );
  const text = summary?.extract?.trim();
  if (!text || summary?.type === "disambiguation") return null;
  return {
    text,
    source: "wikipedia",
    url:
      summary?.content_urls?.desktop?.page ??
      `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`,
  };
}

/** Last.fm wiki text without HTML and the trailing "Read more on Last.fm". */
export function cleanLastfmWiki(html: string): string {
  return html
    .replace(/<a [^>]*>Read more on Last\.fm<\/a>\.?/i, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/** The Last.fm track wiki; needs LASTFM_API_KEY. */
export async function aboutFromLastfm(
  apiKey: string,
  artist: string,
  title: string,
  opts: Opts = {},
): Promise<TlSongInfo["about"]> {
  const url = new URL("https://ws.audioscrobbler.com/2.0/");
  url.search = new URLSearchParams({
    method: "track.getInfo",
    artist,
    track: title,
    api_key: apiKey,
    format: "json",
    autocorrect: "1",
  }).toString();
  const body = await getJson<{
    error?: number;
    message?: string;
    track?: { url?: string; wiki?: { summary?: string } };
  }>("Last.fm", url, opts);
  // Last.fm can answer errors with HTTP 200. Only 6 means "track not found";
  // the others (rate limit, service offline) must be retried.
  if (body?.error && body.error !== 6) {
    throw new SourceError(
      "Last.fm",
      200,
      `error ${body.error}: ${body.message ?? "unknown"}`,
    );
  }
  if (!body?.track) return null;
  const text = cleanLastfmWiki(body.track.wiki?.summary ?? "");
  if (text.length < 40) return null;
  return { text, source: "lastfm", url: body.track.url ?? "" };
}
