import { isAxiosError } from "axios";

/**
 * True when the server answered with a 4xx: the request reached it and was
 * refused. Network errors and 5xx mean "unreachable", not "logged out".
 */
export function isClientError(e: unknown): boolean {
  if (!isAxiosError(e) || !e.response) return false;
  return e.response.status >= 400 && e.response.status < 500;
}

/** 1 s, 2 s, 4 s ... capped at 30 s. */
export function retryDelayMs(attempt: number): number {
  return Math.min(30_000, 1000 * 2 ** attempt);
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Run `fn` until it succeeds or the server refuses it with a 4xx. While the
 * server cannot be reached (restart, phone waking up without network), keep
 * retrying instead of treating the user as logged out. `onFirstFailure` runs
 * once, so the user can be told what is going on.
 */
export async function retryWhileUnreachable<T>(
  fn: () => Promise<T>,
  onFirstFailure: () => void = () => {},
  wait: (ms: number) => Promise<void> = sleep,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fn();
    } catch (e) {
      if (isClientError(e)) throw e;
      console.error(e);
      if (attempt === 0) onFirstFailure();
      await wait(retryDelayMs(attempt));
    }
  }
}

let leaving = false;

/**
 * Called right before the app sends the browser to another page (login
 * redirect, Spotify OAuth). Requests still in flight are aborted by that
 * navigation, and their errors must not show a "can't reach the server"
 * banner for the moment the old page is still visible.
 */
export function markLeavingPage(): void {
  leaving = true;
}

export function isLeavingPage(): boolean {
  return leaving;
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", markLeavingPage);
  window.addEventListener("pagehide", markLeavingPage);
  // A page restored from the back/forward cache is in use again.
  window.addEventListener("pageshow", () => {
    leaving = false;
  });
}

/** Full-page navigation that hides errors from requests it aborts. */
export function leaveTo(href: string): void {
  markLeavingPage();
  window.location.href = href;
}
