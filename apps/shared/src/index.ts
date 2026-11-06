/**
 * Shared by the server and the client. Keep this file free of runtime
 * dependencies: both builds compile it from source.
 */

/** Release and concert check intervals offered in Settings → Radar. */
export const INTERVAL_HOURS = [6, 12, 24, 48, 72, 168] as const;

export type IntervalHours = (typeof INTERVAL_HOURS)[number];
