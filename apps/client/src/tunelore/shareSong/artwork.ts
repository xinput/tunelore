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

/** The box the image is baked into on the card; posters are portrait. */
export interface CoverBox {
  width: number;
  height: number;
  radius: number;
}

const SQUARE: CoverBox = {
  width: COVER_SIZE,
  height: COVER_SIZE,
  radius: COVER_RADIUS,
};

/** The largest box inside `max` with the image's own shape, so nothing is cropped. */
export function fitBox(max: CoverBox, width: number, height: number): CoverBox {
  const scale = Math.min(max.width / width, max.height / height);
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
    radius: max.radius,
  };
}

/** Canvas pixels of a baked cover: the box plus its shadow room, at 3x. */
export function bakedSize(box: CoverBox): { width: number; height: number } {
  return {
    width: (box.width + 2 * COVER_PAD) * COVER_SCALE,
    height: (box.height + 2 * COVER_PAD) * COVER_SCALE,
  };
}

export interface Artwork {
  palette: CardPalette;
  /** The zoomed, blurred background at BG_WIDTH×BG_HEIGHT. */
  background: ImageData;
  /** The box the cover was baked into. */
  box: CoverBox;
  /** The rounded cover with its shadows, bakedSize(box) big. */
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
export async function loadArtwork(
  url: string,
  box: CoverBox = SQUARE,
  /** Treat `box` as the largest size and keep the image's own shape. */
  fit = false,
): Promise<Artwork> {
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
    const baked = fit ? fitBox(box, bitmap.width, bitmap.height) : box;
    return {
      palette,
      background,
      box: baked,
      cover: drawCover(bitmap, palette.glow, baked),
    };
  } finally {
    bitmap.close();
  }
}

/**
 * Bakes the rounded corners and shadows into pixels. iOS Safari draws
 * border-radius, overflow and box-shadow wrongly in the exported image
 * (square edges around the rounded cover); a canvas exports as it looks.
 */
function drawCover(
  bitmap: ImageBitmap,
  glow: string,
  box: CoverBox,
): ImageData {
  const size = bakedSize(box);
  const ctx = context(size.width, size.height);
  ctx.scale(COVER_SCALE, COVER_SCALE);
  ctx.translate(COVER_PAD, COVER_PAD);
  const shape = (inset: number, radius: number) => {
    ctx.beginPath();
    ctx.roundRect(
      inset,
      inset,
      box.width - 2 * inset,
      box.height - 2 * inset,
      radius,
    );
  };

  // Shadow blur and offsets ignore the transform, so they are scaled here.
  // A negative CSS spread is the shape inset by that much.
  ctx.fillStyle = "#000";
  ctx.shadowColor = `rgba(${glow}, 0.45)`;
  ctx.shadowBlur = 80 * COVER_SCALE;
  shape(10, 8);
  ctx.fill();
  ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
  ctx.shadowBlur = 56 * COVER_SCALE;
  ctx.shadowOffsetY = 28 * COVER_SCALE;
  shape(14, 4);
  ctx.fill();
  ctx.shadowColor = "transparent";

  ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
  shape(-1, box.radius + 1);
  ctx.fill();

  shape(0, box.radius);
  ctx.clip();
  ctx.fillStyle = `rgb(${glow})`;
  ctx.fill();
  // object-fit: cover
  const scale = Math.min(bitmap.width / box.width, bitmap.height / box.height);
  const sw = box.width * scale;
  const sh = box.height * scale;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    bitmap,
    (bitmap.width - sw) / 2,
    (bitmap.height - sh) / 2,
    sw,
    sh,
    0,
    0,
    box.width,
    box.height,
  );
  return ctx.getImageData(0, 0, size.width, size.height);
}
