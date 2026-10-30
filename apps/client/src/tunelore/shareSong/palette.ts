/** Colours for the share card, picked from the artwork. */

export type Rgb = [number, number, number];

export interface CardPalette {
  /** Dark tint laid over the blurred background, as "r, g, b". */
  base: string;
  /** Title colour: near white, tinted with the artwork hue. */
  title: string;
  /** Artist colour: the artwork's main colour, light enough to read. */
  accent: string;
  /** Glow behind the cover, as "r, g, b". */
  glow: string;
}

/** The text has to stay readable on the base tint (WCAG AA). */
export const MIN_CONTRAST = 4.5;

export function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

export function hslToRgb(h: number, s: number, l: number): Rgb {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) =>
    l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)) as Rgb;
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The artwork's main colour from RGBA pixels: pixels are grouped into
 * coarse colour buckets, and colourful buckets weigh more than grey or
 * near-black ones, so a red cover on a black field comes out red.
 */
export function dominantColor(pixels: Uint8ClampedArray): Rgb {
  const buckets = new Map<
    number,
    { r: number; g: number; b: number; n: number; score: number }
  >();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if ((pixels[i + 3] ?? 0) < 128) continue;
    const r = pixels[i] ?? 0;
    const g = pixels[i + 1] ?? 0;
    const b = pixels[i + 2] ?? 0;
    const [, s, l] = rgbToHsl([r, g, b]);
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const edge = l < 0.1 || l > 0.92 ? 0.15 : 1;
    const bucket = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0, score: 0 };
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    bucket.n += 1;
    // Squared, so a few colourful pixels outweigh a wide grey field even
    // after the browser averages the sample (iOS does, Chromium only at
    // imageSmoothingQuality "high"); a grey cover still comes out grey.
    bucket.score += (0.02 + s) ** 2 * edge;
    buckets.set(key, bucket);
  }
  let best: { r: number; g: number; b: number; n: number; score: number } = {
    r: 0,
    g: 229,
    b: 171,
    n: 1,
    score: 0,
  };
  for (const bucket of buckets.values()) {
    if (bucket.score > best.score) best = bucket;
  }
  return [
    Math.round(best.r / best.n),
    Math.round(best.g / best.n),
    Math.round(best.b / best.n),
  ];
}

const css = (rgb: Rgb) => `rgb(${rgb.join(", ")})`;

/** Card colours that share the artwork's hue and stay readable. */
export function paletteFrom(color: Rgb): CardPalette {
  const [h, s] = rgbToHsl(color);
  const grey = s < 0.12;
  const base = hslToRgb(h, grey ? 0 : Math.min(s * 0.7, 0.5), 0.12);

  const readable = (sat: number, light: number): Rgb => {
    let rgb = hslToRgb(h, sat, light);
    while (contrast(rgb, base) < MIN_CONTRAST && light < 0.98) {
      light += 0.02;
      rgb = hslToRgb(h, sat, light);
    }
    return rgb;
  };

  const title = readable(grey ? 0 : Math.min(s, 0.4), 0.94);
  const accent = readable(
    grey ? 0 : Math.max(0.45, Math.min(s, 0.85)),
    grey ? 0.78 : 0.7,
  );
  const glow = hslToRgb(h, grey ? 0 : Math.max(s, 0.5), grey ? 0.6 : 0.5);
  return {
    base: base.join(", "),
    title: css(title),
    accent: css(accent),
    glow: glow.join(", "),
  };
}

/**
 * Softens RGBA pixels in place with three box-blur passes (close to a
 * Gaussian). Done by hand because CSS and canvas filters do not survive
 * the export on iOS Safari.
 */
export function boxBlur(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
): void {
  const tmp = new Uint8ClampedArray(pixels.length);
  const pass = (src: Uint8ClampedArray, dst: Uint8ClampedArray, h: boolean) => {
    const outer = h ? height : width;
    const inner = h ? width : height;
    for (let o = 0; o < outer; o++) {
      for (let i = 0; i < inner; i++) {
        const sum = [0, 0, 0, 0];
        let n = 0;
        for (let k = -radius; k <= radius; k++) {
          const j = Math.min(inner - 1, Math.max(0, i + k));
          const idx = (h ? o * width + j : j * width + o) * 4;
          for (let c = 0; c < 4; c++) sum[c]! += src[idx + c] ?? 0;
          n++;
        }
        const out = (h ? o * width + i : i * width + o) * 4;
        for (let c = 0; c < 4; c++) dst[out + c] = sum[c]! / n;
      }
    }
  };
  for (let p = 0; p < 3; p++) {
    pass(pixels, tmp, true);
    pass(tmp, pixels, false);
  }
}

/** Used when the artwork cannot be read: the Tunelore teal. */
export const FALLBACK_PALETTE: CardPalette = paletteFrom([0, 229, 171]);
