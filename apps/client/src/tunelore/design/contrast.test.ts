import { describe, expect, it } from "vitest";

import { contrastRatio } from "./contrast";
import { tokens } from "./tokens";

describe("contrastRatio", () => {
  it("is 21 for black on white", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 1);
  });
});

describe("brand tokens", () => {
  const texts = [
    "text",
    "textMuted",
    "textFaint",
    "teal",
    "danger",
    "gold",
    "warn",
  ] as const;
  const grounds = ["bg", "bgRaised", "surface", "surfaceHover"] as const;

  for (const fg of texts) {
    for (const bg of grounds) {
      it(`${fg} on ${bg} meets 4.5:1`, () => {
        expect(contrastRatio(tokens[fg], tokens[bg])).toBeGreaterThanOrEqual(
          4.5,
        );
      });
    }
  }

  it("on-accent text is readable on both gradient ends", () => {
    expect(contrastRatio(tokens.onAccent, tokens.teal)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrastRatio(tokens.onAccent, tokens.blue)).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it("the mockup grey #6B7280 fails on the page background", () => {
    expect(contrastRatio("#6B7280", tokens.bg)).toBeLessThan(4.5);
  });
});
