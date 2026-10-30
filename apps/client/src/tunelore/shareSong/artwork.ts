import {
  boxBlur,
  type CardPalette,
  dominantColor,
  paletteFrom,
} from "./palette";

/** Background canvas size; the card stretches it, the blur hides that. */
export const BG_WIDTH = 90;
export const BG_HEIGHT = 160;
const ZOOM = 1.18;
const SAMPLE = 48;

/** Cover size on the card, and the room around it for the shadows. */
export const COVER_SIZE = 256;
export const COVER_PAD = 80;
const COVER_RADIUS = 18;
/** The export is 3x; the baked cover matches it. */
const COVER_SCALE = 3;
export const COVER_PIXELS = (COVER_SIZE + 2 * COVER_PAD) * COVER_SCALE;

export interface Artwork {
  palette: CardPalette;
  /** The zoomed, blurred background at BG_WIDTH×BG_HEIGHT. */
  background: ImageData;
  /** The rounded cover with its shadows, COVER_PIXELS square. */
  cover: ImageData;
}

function context(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("No 2D canvas");
  return ctx;
}

/**
 * Reads the cover once for the colours and the blurred background. The
 * cover is fetched (Spotify's CDN is in connect-src) rather than loaded
 * as an <img>, so the canvas is never tainted.
 */
export async function loadArtwork(url: string): Promise<Artwork> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Artwork ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob());
  try {
    const sample = context(SAMPLE, SAMPLE);
    // Average the cover like iOS does, so every browser picks the same hue.
    sample.imageSmoothingQuality = "high";
    sample.drawImage(bitmap, 0, 0, SAMPLE, SAMPLE);
    const palette = paletteFrom(
      dominantColor(sample.getImageData(0, 0, SAMPLE, SAMPLE).data),
    );

    // A centred 9:16 slice of the cover, zoomed in a little.
    const sh = bitmap.height / ZOOM;
    const sw = Math.min(bitmap.width / ZOOM, (sh * BG_WIDTH) / BG_HEIGHT);
    const bg = context(BG_WIDTH, BG_HEIGHT);
    bg.imageSmoothingQuality = "high";
    bg.drawImage(
      bitmap,
      (bitmap.width - sw) / 2,
      (bitmap.height - sh) / 2,
      sw,
      sh,
      0,
      0,
      BG_WIDTH,
      BG_HEIGHT,
    );
    const background = bg.getImageData(0, 0, BG_WIDTH, BG_HEIGHT);
    boxBlur(background.data, BG_WIDTH, BG_HEIGHT, 2);
    return { palette, background, cover: drawCover(bitmap, palette.glow) };
  } finally {
    bitmap.close();
  }
}

/**
 * Bakes the rounded corners and shadows into pixels. iOS Safari draws
 * border-radius, overflow and box-shadow wrongly in the exported image
 * (square edges around the rounded cover); a canvas exports as it looks.
 */
function drawCover(bitmap: ImageBitmap, glow: string): ImageData {
  const ctx = context(COVER_PIXELS, COVER_PIXELS);
  ctx.scale(COVER_SCALE, COVER_SCALE);
  ctx.translate(COVER_PAD, COVER_PAD);
  const box = (inset: number, radius: number) => {
    ctx.beginPath();
    ctx.roundRect(
      inset,
      inset,
      COVER_SIZE - 2 * inset,
      COVER_SIZE - 2 * inset,
      radius,
    );
  };

  // Shadow blur and offsets ignore the transform, so they are scaled here.
  // A negative CSS spread is the shape inset by that much.
  ctx.fillStyle = "#000";
  ctx.shadowColor = `rgba(${glow}, 0.45)`;
  ctx.shadowBlur = 80 * COVER_SCALE;
  box(10, 8);
  ctx.fill();
  ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
  ctx.shadowBlur = 56 * COVER_SCALE;
  ctx.shadowOffsetY = 28 * COVER_SCALE;
  box(14, 4);
  ctx.fill();
  ctx.shadowColor = "transparent";

  ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
  box(-1, COVER_RADIUS + 1);
  ctx.fill();

  box(0, COVER_RADIUS);
  ctx.clip();
  ctx.fillStyle = `rgb(${glow})`;
  ctx.fill();
  // object-fit: cover
  const side = Math.min(bitmap.width, bitmap.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    COVER_SIZE,
    COVER_SIZE,
  );
  return ctx.getImageData(0, 0, COVER_PIXELS, COVER_PIXELS);
}
