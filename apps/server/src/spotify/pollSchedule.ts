/**
 * Adaptive play polling. Spotify's recently-played list holds the last 50
 * plays, so a user who has not played anything for a while can be polled
 * less often without losing plays.
 */

/** A user counts as listening for this long after their latest play. */
export const ACTIVE_WINDOW_MS = 30 * 60 * 1000;
/** Poll interval for a user who is not listening. */
export const IDLE_INTERVAL_MS = 10 * 60 * 1000;

export interface PollState {
  /** Latest played_at seen for this user. */
  lastPlayAt?: number;
  /** When this user was last polled. */
  lastPollAt?: number;
}

/**
 * True when the user should be polled on this tick. Unknown users (fresh
 * start) and listening users are polled on every tick; idle users every
 * IDLE_INTERVAL_MS. A tick may run a little early, so the idle check keeps a
 * small margin.
 */
export function shouldPoll(state: PollState | undefined, now: number): boolean {
  if (!state?.lastPollAt) return true;
  if (
    state.lastPlayAt !== undefined &&
    now - state.lastPlayAt < ACTIVE_WINDOW_MS
  ) {
    return true;
  }
  return now - state.lastPollAt >= IDLE_INTERVAL_MS - 5_000;
}

export class PollScheduler {
  private states = new Map<string, PollState>();

  shouldPoll(userId: string, now = Date.now()): boolean {
    return shouldPoll(this.states.get(userId), now);
  }

  /** Records a poll; `latestPlayAt` is the newest played_at it returned. */
  polled(userId: string, latestPlayAt: number | undefined, now = Date.now()) {
    const state = this.states.get(userId) ?? {};
    state.lastPollAt = now;
    if (
      latestPlayAt !== undefined &&
      (state.lastPlayAt === undefined || latestPlayAt > state.lastPlayAt)
    ) {
      state.lastPlayAt = latestPlayAt;
    }
    this.states.set(userId, state);
  }
}
