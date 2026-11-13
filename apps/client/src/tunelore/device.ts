const KEY = "tunelore.deviceId";

/**
 * This browser profile's id, minted and stored on first use.
 *
 * Push subscriptions are per device but the server's records are per user, so
 * a decision about push needs an id of its own: a device that declined has no
 * push endpoint to be identified by.
 *
 * Returns null when `localStorage` cannot be read or written — a private
 * window, blocked site data, a full quota. Callers treat null as "do nothing":
 * without an id there is no decision to look up or record.
 */
export function getDeviceId(): string | null {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored) return stored;
    const minted = crypto.randomUUID();
    localStorage.setItem(KEY, minted);
    return minted;
  } catch {
    return null;
  }
}
