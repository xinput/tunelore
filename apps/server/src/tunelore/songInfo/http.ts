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

/** A source asking for a longer pause than this is tried again another time. */
const MAX_RETRY_AFTER_MS = 10_000;

/** The pause a busy source asks for; 0 without a Retry-After in seconds. */
function retryAfterMs(res: Response): number {
  const seconds = Number(res.headers.get("Retry-After"));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
}

/**
 * GET a JSON body. 404 gives null (the source has nothing). 503 and 429 are
 * retried with a growing pause, because MusicBrainz answers "busy" with a 503
 * for a few seconds at a time; other errors throw a SourceError.
 * `beforeAttempt` runs before every request, retries included.
 */
export async function getJson<T>(
  source: string,
  url: string | URL,
  opts: {
    retries?: number;
    sleep?: Sleep;
    timeoutMs?: number;
    beforeAttempt?: () => Promise<void>;
  } = {},
): Promise<T | null> {
  const retries = opts.retries ?? 3;
  const sleep = opts.sleep ?? realSleep;
  for (let attempt = 0; ; attempt += 1) {
    await opts.beforeAttempt?.();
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
      const asked = retryAfterMs(res);
      if (asked <= MAX_RETRY_AFTER_MS) {
        await sleep(Math.max(1500 * (attempt + 1), asked));
        continue;
      }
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
