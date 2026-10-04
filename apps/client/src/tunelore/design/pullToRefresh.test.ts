import { describe, expect, it } from "vitest";

import { PULL_THRESHOLD, pullOffset } from "./pullToRefresh";

describe("pullOffset", () => {
  it("ignores upward moves", () => {
    expect(pullOffset(-30)).toBe(0);
  });

  it("moves at half speed and needs a deliberate pull to trigger", () => {
    expect(pullOffset(100)).toBe(50);
    expect(pullOffset(140)).toBe(PULL_THRESHOLD);
  });

  it("caps the offset", () => {
    expect(pullOffset(1000)).toBe(110);
  });
});
