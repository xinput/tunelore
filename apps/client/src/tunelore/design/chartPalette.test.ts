import { describe, expect, it } from "vitest";

import { chartPalette } from "./chartPalette";
import { contrastRatio } from "./contrast";
import { tokens } from "./tokens";

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

/** OKLab coordinates of a #RRGGBB color. */
function oklab(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const r = srgbToLinear((n >> 16) & 255);
  const g = srgbToLinear((n >> 8) & 255);
  const b = srgbToLinear(n & 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

describe("chartPalette", () => {
  it("has 8 unique colors, teal first and blue second", () => {
    expect(chartPalette).toHaveLength(8);
    expect(new Set(chartPalette).size).toBe(8);
    expect(chartPalette[0]).toBe("#00AD82");
    expect(chartPalette[1]).toBe("#447BE4");
  });

  it("every color reads as a graphic on the card surface (3:1)", () => {
    for (const c of chartPalette) {
      expect(contrastRatio(c, tokens.surface), c).toBeGreaterThanOrEqual(3);
    }
  });

  it("stays inside the dark lightness band (OKLCH L 0.48–0.67)", () => {
    for (const c of chartPalette) {
      const [L] = oklab(c);
      expect(L, c).toBeGreaterThanOrEqual(0.48);
      expect(L, c).toBeLessThanOrEqual(0.67);
    }
  });

  it("neighbors are clearly different for full-color vision (ΔE ≥ 15)", () => {
    for (let i = 0; i < chartPalette.length - 1; i += 1) {
      const a = oklab(chartPalette[i] ?? "");
      const b = oklab(chartPalette[i + 1] ?? "");
      const dE = 100 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      expect(
        dE,
        `${chartPalette[i]} vs ${chartPalette[i + 1]}`,
      ).toBeGreaterThanOrEqual(15);
    }
  });
});
