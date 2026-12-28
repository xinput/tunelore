import { Version } from "../../tools/version";

/** MusicBrainz, LRCLIB and Wikimedia ask clients to name themselves. */
export const USER_AGENT = `Tunelore/${Version.thisOne().toString()} ( https://github.com/xinput/tunelore )`;

export class SourceError extends Error {
  constructor(
    readonly source: string,
    readonly status: number | null,
    message: string,
  ) {
    super(`${source}: ${message}`);
  }
}

export type Sleep = (ms: number) => Promise<void>;
export const realSleep: Sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * GET a JSON body. 404 gives null (the source has nothing). 503 and 429 are
 * retried with a growing pause, because MusicBrainz answers "busy" with a 503
 * for a few seconds at a time; other errors throw a SourceError.
 */
export async function getJson<T>(
  source: string,
  url: string | URL,
  opts: { retries?: number; sleep?: Sleep; timeoutMs?: number } = {},
): Promise<T | null> {
  const retries = opts.retries ?? 3;
  const sleep = opts.sleep ?? realSleep;
  for (let attempt = 0; ; attempt += 1) {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
      });
    } catch (e) {
      throw new SourceError(source, null, (e as Error).message);
    }
    if (res.status === 404) return null;
    if ((res.status === 503 || res.status === 429) && attempt < retries) {
      await sleep(1500 * (attempt + 1));
      continue;
    }
    if (!res.ok) {
      throw new SourceError(source, res.status, `HTTP ${res.status}`);
    }
    try {
      return (await res.json()) as T;
    } catch {
      throw new SourceError(source, res.status, "invalid JSON");
    }
  }
}
