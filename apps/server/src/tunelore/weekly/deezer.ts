import { artistKey } from "./normalize";

const API_URL = "https://api.deezer.com";
/** Deezer error 800 ("no data"): unknown id or empty result. */
const NO_DATA = 800;

export class DeezerError extends Error {
  constructor(
    readonly code: number | string,
    message: string,
  ) {
    super(`Deezer error ${code}: ${message}`);
  }
}

export type DeezerArtist = { id: number; name: string };

export type DeezerClient = {
  searchArtist(name: string): Promise<DeezerArtist | null>;
  related(id: number): Promise<DeezerArtist[]>;
  topTracks(id: number): Promise<{ title: string; artist: string }[]>;
};

type DeezerBody<T> = {
  data?: T[];
  error?: { code?: number; message?: string };
};

/**
 * No API key needed. Requests are sequential with `gapMs` between them
 * (Deezer allows 50 per 5 s). Errors arrive as a 200 with an error object.
 */
export function createDeezerClient(
  opts: {
    gapMs?: number;
    sleep?: (ms: number) => Promise<void>;
    timeoutMs?: number;
  } = {},
): DeezerClient {
  const gapMs = opts.gapMs ?? 120;
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const sleep =
    opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  let calls = 0;

  const list = async <T>(
    path: string,
    params: Record<string, string>,
  ): Promise<T[]> => {
    if (calls++ > 0) {
      await sleep(gapMs);
    }
    const url = new URL(API_URL + path);
    url.search = new URLSearchParams(params).toString();
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    const body = (await res.json().catch(() => null)) as DeezerBody<T> | null;
    if (body?.error?.code === NO_DATA) {
      return [];
    }
    if (!res.ok || !body || body.error) {
      throw new DeezerError(
        body?.error?.code ?? res.status,
        body?.error?.message ?? res.statusText,
      );
    }
    return body.data ?? [];
  };

  return {
    async searchArtist(name) {
      const wanted = artistKey(name);
      const found = await list<DeezerArtist>("/search/artist", {
        q: name,
        limit: "5",
      });
      const match = found.find((a) => artistKey(a.name) === wanted);
      return match ? { id: match.id, name: match.name } : null;
    },
    async related(id) {
      const found = await list<DeezerArtist>(`/artist/${id}/related`, {
        limit: "20",
      });
      return found.map((a) => ({ id: a.id, name: a.name }));
    },
    async topTracks(id) {
      const found = await list<{ title: string; artist: { name: string } }>(
        `/artist/${id}/top`,
        { limit: "10" },
      );
      return found.map((t) => ({ title: t.title, artist: t.artist.name }));
    },
  };
}
