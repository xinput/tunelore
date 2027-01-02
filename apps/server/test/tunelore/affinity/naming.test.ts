import { describe, expect, it } from "vitest";

import { CollaborativeMode } from "../../../src/database/queries/collaborative";
import {
  affinityDescription,
  affinityKey,
  affinityPlaylistName,
  intervalLabel,
} from "../../../src/tunelore/affinity/naming";

describe("affinityKey", () => {
  it("adds the owner, dedupes and sorts ids", () => {
    expect(affinityKey("b", ["c", "a", "c"])).toEqual({
      userIds: ["a", "b", "c"],
      key: "a,b,c",
    });
  });

  it("gives the same key whether or not the owner is listed", () => {
    expect(affinityKey("b", ["b", "a"]).key).toBe(affinityKey("b", ["a"]).key);
  });
});

describe("affinityPlaylistName", () => {
  it("names owner first, others by username", () => {
    expect(affinityPlaylistName("Alex", ["cleo", "Ben"])).toBe(
      "Tunelore Alex x Ben x cleo",
    );
  });

  it("shortens five or more users", () => {
    expect(affinityPlaylistName("A", ["B", "C", "D", "E"])).toBe(
      "Tunelore A x B +3",
    );
  });

  it("keeps names within 100 characters", () => {
    const name = affinityPlaylistName("x".repeat(80), ["y".repeat(80)]);
    expect([...name].length).toBeLessThanOrEqual(100);
    expect(name.startsWith("Tunelore x")).toBe(true);
  });

  it("does not split an emoji when cutting", () => {
    const name = affinityPlaylistName("🎧".repeat(60), ["Ben"]);
    expect([...name].length).toBeLessThanOrEqual(100);
    expect(name).not.toMatch(/[\uD800-\uDBFF]$/);
  });
});

describe("affinityDescription", () => {
  it("describes mode, interval and date", () => {
    expect(
      affinityDescription(
        CollaborativeMode.AVERAGE,
        { type: "preset", name: "This month" },
        new Date("2026-10-09T10:00:00Z"),
      ),
    ).toBe("Shared taste · Average · This month · Updated Fri 9 Oct");
  });

  it("names minima mode", () => {
    expect(
      affinityDescription(
        CollaborativeMode.MINIMA,
        { type: "preset", name: "All" },
        new Date("2026-10-09T10:00:00Z"),
      ),
    ).toBe("Shared taste · In common · All · Updated Fri 9 Oct");
  });
});

describe("intervalLabel", () => {
  it("labels a custom range", () => {
    expect(
      intervalLabel({
        type: "custom",
        start: new Date("2026-03-12T12:00:00Z"),
        end: new Date("2026-04-04T12:00:00Z"),
      }),
    ).toBe("12 Mar – 4 Apr 2026");
  });

  it("labels a preset by its name", () => {
    expect(intervalLabel({ type: "preset", name: "This year" })).toBe(
      "This year",
    );
  });
});
