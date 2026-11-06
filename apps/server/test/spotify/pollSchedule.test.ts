import { describe, expect, it } from "vitest";

import {
  ACTIVE_WINDOW_MS,
  IDLE_INTERVAL_MS,
  PollScheduler,
  shouldPoll,
} from "../../src/spotify/pollSchedule";

const MIN = 60_000;
const T = 1_800_000_000_000;

describe("shouldPoll", () => {
  it("polls unknown users", () => {
    expect(shouldPoll(undefined, T)).toBe(true);
    expect(shouldPoll({}, T)).toBe(true);
  });

  it("polls listening users on every tick", () => {
    const state = { lastPlayAt: T - 20 * MIN, lastPollAt: T - 2 * MIN };
    expect(shouldPoll(state, T)).toBe(true);
  });

  it("polls idle users every IDLE_INTERVAL_MS", () => {
    const lastPlayAt = T - ACTIVE_WINDOW_MS - MIN;
    expect(shouldPoll({ lastPlayAt, lastPollAt: T - 2 * MIN }, T)).toBe(false);
    expect(shouldPoll({ lastPlayAt, lastPollAt: T - 8 * MIN }, T)).toBe(false);
    // Ticks drift by a few ms; ten minutes minus a little still counts.
    expect(
      shouldPoll({ lastPlayAt, lastPollAt: T - IDLE_INTERVAL_MS + 1_000 }, T),
    ).toBe(true);
  });

  it("treats users with no plays yet as idle", () => {
    expect(shouldPoll({ lastPollAt: T - 2 * MIN }, T)).toBe(false);
    expect(shouldPoll({ lastPollAt: T - 10 * MIN }, T)).toBe(true);
  });
});

describe("PollScheduler", () => {
  it("keeps the newest play and wakes up on a new one", () => {
    const s = new PollScheduler();
    s.polled("u", T - 60 * MIN, T - 2 * MIN);
    expect(s.shouldPoll("u", T)).toBe(false);
    // An older play from a later poll does not move lastPlayAt back.
    s.polled("u", T - 90 * MIN, T - 10 * MIN);
    s.polled("u", undefined, T);
    expect(s.shouldPoll("u", T + 2 * MIN)).toBe(false);
    s.polled("u", T + MIN, T + 2 * MIN);
    expect(s.shouldPoll("u", T + 4 * MIN)).toBe(true);
  });
});
