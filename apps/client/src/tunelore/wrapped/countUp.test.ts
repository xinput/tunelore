import { describe, expect, it } from "vitest";

import { countUpValue } from "./wrapped";

describe("countUpValue", () => {
  it("starts at 0", () => {
    expect(countUpValue(79343, 0)).toBe(0);
  });

  it("reaches the target at 1500 ms and stays there", () => {
    expect(countUpValue(79343, 1500)).toBe(79343);
    expect(countUpValue(79343, 9000)).toBe(79343);
  });

  it("eases out: more than half done at half the time", () => {
    expect(countUpValue(1000, 750)).toBe(875);
  });

  it("never exceeds the target and never goes negative", () => {
    for (let t = -100; t <= 3000; t += 37) {
      const v = countUpValue(123, t);
      expect(v).toBeLessThanOrEqual(123);
      expect(v).toBeGreaterThanOrEqual(0);
    }
  });

  it("honours a custom duration", () => {
    expect(countUpValue(50, 500, 500)).toBe(50);
  });
});
