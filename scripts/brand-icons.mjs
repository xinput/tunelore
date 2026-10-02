// One-off: copies the brand package into apps/client/public and generates
// derived icons (spec §3). Run with `node scripts/brand-icons.mjs`; the output
// is committed and CI never runs this.
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = join(root, "assets/tunelore-brand-package");
const pub = join(root, "apps/client/public");
const brand = join(pub, "brand");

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

const copies = [
  ["logos/tunelore-emblem-transparent.png", join(brand, "emblem.png")],
  ["logos/tunelore-logo-full-color-transparent.png", join(brand, "logo-full.png")],
  ["logos/tunelore-monochrome-transparent.png", join(brand, "logo-mono.png")],
  ["backgrounds/tunelore-background-1920x1080.png", join(brand, "background.png")],
  ["backgrounds/tunelore-splash-login-1920x390.png", join(pub, "tunelore-splash-login.png")],
  ["icons/tunelore-favicon-180.png", join(pub, "apple-touch-icon.png")],
  ["icons/tunelore-favicon-192.png", join(pub, "logo192.png")],
  ["icons/tunelore-favicon-512.png", join(pub, "logo512.png")],
];
for (const [from, to] of copies) await copyFile(join(pkg, from), to);

await sharp(join(pkg, "backgrounds/tunelore-background-1920x1080.png"))
  .webp({ quality: 80 })
  .toFile(join(brand, "background.webp"));

const sizes = [16, 32, 48, 64];
const pngs = await Promise.all(
  sizes.map(async (size) => ({
    size,
    data: await readFile(join(pkg, `icons/tunelore-favicon-${size}.png`)),
  })),
);
await writeFile(join(pub, "favicon.ico"), ico(pngs));

// Crop inside the icon's own rounded tile so no tile edge shows under a mask.
const mark = await sharp(join(pkg, "icons/tunelore-app-icon-1024.png"))
  .extract({ left: 140, top: 140, width: 744, height: 744 })
  .resize(410, 410)
  .toBuffer();
await sharp({
  create: { width: 512, height: 512, channels: 4, background: "#0B0F14" },
})
  .composite([{ input: mark, gravity: "center" }])
  .png()
  .toFile(join(brand, "icon-maskable-512.png"));

console.log("brand icons written");
