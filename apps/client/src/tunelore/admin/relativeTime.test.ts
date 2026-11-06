import { describe, expect, it } from "vitest";

import { relativeTime } from "./relativeTime";

const NOW = Date.parse("2026-11-06T12:00:00Z");

describe("relativeTime", () => {
  it("formats past times", () => {
    expect(relativeTime("2026-11-06T11:59:30Z", NOW)).toBe("just now");
    expect(relativeTime("2026-11-06T11:55:00Z", NOW)).toBe("5 minutes ago");
    expect(relativeTime("2026-11-06T10:00:00Z", NOW)).toBe("2 hours ago");
    expect(relativeTime("2026-11-05T12:00:00Z", NOW)).toBe("yesterday");
  });
});
