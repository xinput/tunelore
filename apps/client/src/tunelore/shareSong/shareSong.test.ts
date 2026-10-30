import { describe, expect, it } from "vitest";

import {
  boxBlur,
  contrast,
  dominantColor,
  MIN_CONTRAST,
  paletteFrom,
  type Rgb,
} from "./palette";
import { artistLine, songFileName, splitTitle } from "./song";

function pixels(colors: [Rgb, number][]): Uint8ClampedArray {
  const out: number[] = [];
  for (const [rgb, count] of colors) {
    for (let i = 0; i < count; i++) out.push(...rgb, 255);
  }
  return new Uint8ClampedArray(out);
}

const parse = (rgb: string) =>
  rgb.match(/\d+/g)!.slice(0, 3).map(Number) as Rgb;

describe("dominantColor", () => {
  it("prefers the colourful part over a larger black field", () => {
    const [r, g, b] = dominantColor(
      pixels([
        [[0, 0, 0], 600],
        [[190, 30, 50], 200],
      ]),
    );
    expect(r).toBeGreaterThan(150);
    expect(g).toBeLessThan(60);
    expect(b).toBeLessThan(80);
  });

  // An averaged sample (iOS) of a painted cover: wide dark grey, muted blue.
  it("keeps a muted colour over a wide dark grey field", () => {
    const [r, g, b] = dominantColor(
      pixels([
        [[45, 46, 48], 1400],
        [[50, 56, 78], 300],
      ]),
    );
    expect(b - r).toBeGreaterThan(20);
    expect(g).toBeLessThan(b);
  });

  it("keeps a grey cover grey", () => {
    const [r, g, b] = dominantColor(
      pixels([
        [[40, 40, 40], 900],
        [[200, 200, 200], 300],
      ]),
    );
    expect(r).toBe(g);
    expect(g).toBe(b);
  });

  it("ignores transparent pixels", () => {
    const data = pixels([[[20, 80, 200], 10]]);
    const clear = new Uint8ClampedArray([255, 0, 0, 0, 255, 0, 0, 0]);
    const [r, , b] = dominantColor(new Uint8ClampedArray([...clear, ...data]));
    expect(b).toBeGreaterThan(r);
  });
});

describe("paletteFrom", () => {
  const cases: [string, Rgb][] = [
    ["red", [190, 30, 50]],
    ["yellow", [250, 220, 40]],
    ["grey", [128, 128, 128]],
    ["near white", [245, 240, 235]],
    ["deep blue", [10, 20, 90]],
  ];

  it.each(cases)("keeps %s text readable on the base tint", (_, color) => {
    const p = paletteFrom(color);
    const base = parse(p.base);
    expect(contrast(parse(p.title), base)).toBeGreaterThanOrEqual(MIN_CONTRAST);
    expect(contrast(parse(p.accent), base)).toBeGreaterThanOrEqual(
      MIN_CONTRAST,
    );
  });

  it("keeps grey artwork grey", () => {
    const [r, g, b] = parse(paletteFrom([120, 120, 125]).accent);
    expect(r).toBe(g);
    expect(g).toBe(b);
  });
});

describe("boxBlur", () => {
  it("spreads a bright pixel into its neighbours", () => {
    const data = new Uint8ClampedArray(5 * 5 * 4);
    data.set([255, 255, 255, 255], (2 * 5 + 2) * 4);
    boxBlur(data, 5, 5, 1);
    expect(data[(2 * 5 + 1) * 4]).toBeGreaterThan(0);
    expect(data[(2 * 5 + 2) * 4]).toBeLessThan(255);
  });
});

describe("splitTitle", () => {
  it("moves featured artists out of the title", () => {
    expect(splitTitle("Witness The End (feat. Motionless In White)")).toEqual({
      title: "Witness The End",
      featured: ["Motionless In White"],
    });
  });

  it("splits several guests", () => {
    expect(splitTitle("Song [ft. A, B & C]").featured).toEqual(["A", "B", "C"]);
  });

  it("leaves other brackets alone", () => {
    expect(splitTitle("Song (Live)")).toEqual({
      title: "Song (Live)",
      featured: [],
    });
  });
});

describe("artistLine", () => {
  it("adds guests the artist list lacks, once", () => {
    expect(
      artistLine(
        ["Fit for a King", "Motionless In White"],
        ["motionless in white"],
      ),
    ).toBe("Fit for a King & Motionless In White");
    expect(artistLine(["A"], ["B", "C"])).toBe("A, B & C");
    expect(artistLine(["A"], [])).toBe("A");
  });
});

describe("songFileName", () => {
  it("builds a safe file name", () => {
    expect(songFileName("Beyoncé", "Halo / Remix!")).toBe(
      "tunelore-beyonce-halo-remix.png",
    );
    expect(songFileName("", "")).toBe("tunelore-song.png");
  });
});
