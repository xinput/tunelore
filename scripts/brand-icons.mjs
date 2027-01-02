// Builds every logo, icon and banner from the SVG masters in
// assets/tunelore-brand-package/logos. Run with `node scripts/brand-icons.mjs`
// after changing a master; the output is committed and CI never runs this.
// The playlist covers are separate: see docs/covers.
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = join(root, "assets/tunelore-brand-package");
const logos = join(pkg, "logos");
const icons = join(pkg, "icons");
const pub = join(root, "apps/client/public");
const brand = join(pub, "brand");
const serverPub = join(root, "apps/server/src/public");

const BG = "#0B0F14";
const LIGHT = "#E5E7EB";
/** viewBox of the emblem and the wordmark masters. */
const EMBLEM = { w: 270, h: 289 };
const WORDMARK = { w: 616, h: 100 };

const inner = (svg) =>
  svg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
const master = async (name) =>
  inner(await readFile(join(logos, `tunelore-${name}.svg`), "utf8"));

const emblem = await master("emblem");
const emblemLight = await master("emblem-light");
const emblemDark = await master("emblem-dark");
const small = await master("emblem-small");
// The masters use the gradient id "g"; the wordmark gets its own in a lockup.
const wordmark = (await master("wordmark"))
  .replace('id="g"', 'id="w"')
  .replaceAll("url(#g)", "url(#w)");
const mono = (svg, color) =>
  svg
    .replace(/<defs>[\s\S]*?<\/defs>/, "")
    .replaceAll("url(#w)", color)
    .replaceAll(LIGHT, color);

const svg = (w, h, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`;
const place = (body, x, y, scale) =>
  `<g transform="translate(${x} ${y}) scale(${scale})">${body}</g>`;

/** Emblem and wordmark side by side, `h` high, with its top left at x, y. */
function lockup(mark, word, x, y, h) {
  const markScale = h / EMBLEM.h;
  const wordScale = (h * 0.42) / WORDMARK.h;
  const markWidth = EMBLEM.w * markScale;
  const gap = h * 0.16;
  return {
    width: markWidth + gap + WORDMARK.w * wordScale,
    body:
      place(mark, x, y, markScale) +
      // Centred on the record, not on the tall finger
      place(word, x + markWidth + gap, y + h * 0.36, wordScale),
  };
}

/** `body` centred on a canvas of w×h. */
function centred(w, h, height, background) {
  const { width } = lockup(emblem, wordmark, 0, 0, height);
  const x = (w - width) / 2;
  return svg(
    w,
    h,
    background + lockup(emblem, wordmark, x, (h - height) / 2, height).body,
  );
}

/** The emblem on the brand background; `share` is its height in the tile. */
function tile(share) {
  const scale = (512 * share) / EMBLEM.h;
  return svg(
    512,
    512,
    `<rect width="512" height="512" fill="${BG}"/>` +
      place(
        emblem,
        (512 - EMBLEM.w * scale) / 2,
        (512 - EMBLEM.h * scale) / 2,
        scale,
      ),
  );
}

const render = (source, width) => {
  const own = Number(/width="([\d.]+)"/.exec(source)[1]);
  return sharp(Buffer.from(source), { density: (72 * width) / own })
    .resize({ width })
    .png({ compressionLevel: 9 });
};

/** Packs PNG buffers into one .ico (PNG-compressed entries). */
function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const entries = [];
  let offset = 6 + 16 * pngs.length;
  for (const { size, data } of pngs) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
}

await mkdir(brand, { recursive: true });

// Logos: SVG for every use that can take it, PNG exports for the rest.
const LOCKUP_H = 289;
const full = lockup(emblem, wordmark, 0, 0, LOCKUP_H);
const fullSvg = svg(Math.ceil(full.width), LOCKUP_H, full.body);
const monoSvg = (mark, color) =>
  svg(
    Math.ceil(full.width),
    LOCKUP_H,
    lockup(mark, mono(wordmark, color), 0, 0, LOCKUP_H).body,
  );
const lightSvg = monoSvg(emblemLight, LIGHT);
await writeFile(join(logos, "tunelore-logo.svg"), fullSvg);
await writeFile(join(logos, "tunelore-logo-light.svg"), lightSvg);
await writeFile(join(logos, "tunelore-logo-dark.svg"), monoSvg(emblemDark, BG));

const emblemSvg = svg(EMBLEM.w, EMBLEM.h, emblem);
const exports = [
  ["tunelore-emblem-transparent.png", emblemSvg, 1080],
  ["tunelore-logo-full-color-transparent.png", fullSvg, 1970],
  ["tunelore-monochrome-transparent.png", lightSvg, 1970],
  [
    "tunelore-wordmark-transparent.png",
    svg(WORDMARK.w, WORDMARK.h, wordmark),
    1400,
  ],
];
for (const [name, source, width] of exports) {
  await render(source, width).toFile(join(logos, name));
}
await copyFile(join(logos, "tunelore-emblem.svg"), join(brand, "emblem.svg"));
// Android draws the notification badge from the alpha channel only.
await render(svg(EMBLEM.w, EMBLEM.h, emblemLight), 96).toFile(
  join(brand, "badge.png"),
);
await render(fullSvg, 1200).toFile(join(brand, "logo-full.png"));

// Favicons: the simplified mark up to 32px, where the grooves would blur.
const favicon = (size) =>
  size <= 32
    ? render(svg(16, 16, small), size)
    : sharp(Buffer.from(emblemSvg), { density: (72 * size) / 100 })
        .resize(size, size, { fit: "contain", background: "#0000" })
        .png({ compressionLevel: 9 });
const pngs = [];
for (const size of [16, 32, 48, 64, 128, 256]) {
  const data = await favicon(size).toBuffer();
  await writeFile(join(icons, `tunelore-favicon-${size}.png`), data);
  if (size <= 64) pngs.push({ size, data });
}
await writeFile(join(pub, "favicon.ico"), ico(pngs));

// App icons are opaque: iOS fills transparent pixels with white.
const opaque = (source, width) =>
  render(source, width).flatten({ background: BG });
const app = tile(0.68);
await opaque(app, 1024).toFile(join(icons, "tunelore-app-icon-1024.png"));
for (const [size, name] of [
  [180, "apple-touch-icon.png"],
  [192, "logo192.png"],
  [512, "logo512.png"],
]) {
  const data = await opaque(app, size).toBuffer();
  await writeFile(join(icons, `tunelore-favicon-${size}.png`), data);
  await writeFile(join(pub, name), data);
}
// Android may crop a maskable icon to a circle 80% wide.
await opaque(tile(0.54), 512).toFile(join(brand, "icon-maskable-512.png"));

// Link preview, served by the API (see client/scripts/run/variables.sh).
await opaque(
  centred(1200, 628, 220, `<rect width="1200" height="628" fill="${BG}"/>`),
  1200,
).toFile(join(serverPub, "tunelore_1200.png"));

// Login banner.
const waves = `<defs>
  <linearGradient id="b1" x1="0" y1="0" x2=".9" y2=".5"><stop offset="0" stop-color="#3B82F6" stop-opacity=".6"/><stop offset="1" stop-color="#3B82F6" stop-opacity="0"/></linearGradient>
  <linearGradient id="b2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3B82F6" stop-opacity=".3"/><stop offset="1" stop-color="#3B82F6" stop-opacity="0"/></linearGradient>
  <linearGradient id="t1" x1="1" y1="0" x2=".1" y2=".6"><stop offset="0" stop-color="#00E5AB" stop-opacity=".42"/><stop offset="1" stop-color="#00E5AB" stop-opacity="0"/></linearGradient>
  <linearGradient id="t2" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#00E5AB" stop-opacity=".16"/><stop offset="1" stop-color="#00E5AB" stop-opacity="0"/></linearGradient>
</defs>
<rect width="1920" height="390" fill="${BG}"/>
<path d="M0 90C200 130 420 250 760 390H0Z" fill="url(#b2)"/>
<path d="M0 215C220 200 420 270 700 390H0Z" fill="url(#b1)"/>
<path d="M1920 0H1640C1500 110 1400 240 1180 390H1920Z" fill="url(#t2)"/>
<path d="M1920 60C1680 90 1560 270 1240 390H1920Z" fill="url(#t1)"/>`;
// Login crops the banner to its middle, so the logo has to fit in 1360px.
const banner = opaque(centred(1920, 390, 220, waves), 1920);
const bannerPng = await banner.toBuffer();
await writeFile(
  join(pkg, "backgrounds/tunelore-splash-login-1920x390.png"),
  bannerPng,
);
await writeFile(join(pub, "tunelore-splash-login.png"), bannerPng);

// UI background.
const background = join(pkg, "backgrounds/tunelore-background-1920x1080.png");
await copyFile(background, join(brand, "background.png"));
await sharp(background)
  .webp({ quality: 80 })
  .toFile(join(brand, "background.webp"));

// Fallback cover for tracks/albums/artists without artwork: a neutral
// surface square with a faint note (replaces upstream's grey note image).
const cover = (opacity) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><rect width="300" height="300" fill="#232A33"/><g fill="none" stroke="rgba(229,231,235,${opacity})" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"><path d="M128 190V100l70-14v86"/><circle cx="110" cy="190" r="18"/><circle cx="180" cy="172" r="18"/></g></svg>`,
  );
await sharp(cover(0.35)).png().toFile(join(pub, "no_data.png"));
await sharp(cover(0.2)).png().toFile(join(pub, "no_data_faded.png"));

console.log("brand assets written");
