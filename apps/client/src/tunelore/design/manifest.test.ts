import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

const publicDir = join(__dirname, "../../../public");

type Icon = { src: string; sizes: string; purpose?: string };
const manifest = JSON.parse(
  readFileSync(join(publicDir, "manifest.json"), "utf8"),
) as { icons: Icon[] };

describe("PWA manifest", () => {
  it("has a 512px icon for purpose any", () => {
    expect(
      manifest.icons.some((i) => i.purpose === "any" && i.sizes === "512x512"),
    ).toBe(true);
  });

  it("has a maskable icon from the brand package", () => {
    const maskable = manifest.icons.find((i) => i.purpose === "maskable");
    expect(maskable?.src).toContain("brand/icon-maskable-512.png");
  });

  it("only points at icon files that exist", () => {
    for (const icon of manifest.icons) {
      const file = icon.src.split("?")[0] ?? "";
      expect(existsSync(join(publicDir, file)), file).toBe(true);
    }
  });
});

/** RGBA of the top-left pixel of a PNG (the first pixel is never filtered). */
function topLeft(file: string): number[] {
  const png = readFileSync(join(publicDir, file));
  let pos = 8;
  let colorType = 0;
  const idat: Buffer[] = [];
  while (pos < png.length) {
    const len = png.readUInt32BE(pos);
    const type = png.toString("ascii", pos + 4, pos + 8);
    const data = png.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") colorType = data[9]!;
    if (type === "IDAT") idat.push(data);
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const [r, g, b] = [raw[1]!, raw[2]!, raw[3]!];
  return [r, g, b, colorType === 6 ? raw[4]! : 255];
}

describe("app icons", () => {
  // iOS fills transparent icon pixels with white: the home-screen icon
  // looked light and showed the emblem's cut-out artifacts.
  it.each([
    "apple-touch-icon.png",
    "logo192.png",
    "logo512.png",
    "brand/icon-maskable-512.png",
  ])("%s has an opaque dark background", (file) => {
    const [r, g, b, a] = topLeft(file);
    expect(a).toBe(255);
    expect(Math.max(r!, g!, b!)).toBeLessThan(40);
  });

  it("index.html and the manifest bust the icon cache together", () => {
    const html = readFileSync(join(publicDir, "index.html"), "utf8");
    expect(html).toContain("apple-touch-icon.png?v=4");
    for (const icon of manifest.icons) expect(icon.src).toContain("?v=4");
  });
});

describe("link preview", () => {
  // Chat apps only load absolute image URLs. The container writes the API's
  // address into index.html at start, so the real command is run here.
  it("points at the API's image once the container has started", () => {
    const script = readFileSync(
      join(publicDir, "../scripts/run/variables.sh"),
      "utf8",
    );
    const command = script
      .split("\n")
      .filter((l) => l.startsWith("sed") && l.includes("tunelore_1200"));
    expect(command).toHaveLength(1);

    const dir = mkdtempSync(join(tmpdir(), "tl-preview-"));
    try {
      copyFileSync(join(publicDir, "index.html"), join(dir, "index.html"));
      execFileSync("sh", ["-c", command[0]!], {
        env: {
          ...process.env,
          VAR_PATH: dir,
          API_ENDPOINT: "https://api.example.com",
        },
      });
      const html = readFileSync(join(dir, "index.html"), "utf8");
      const image =
        'content="https://api.example.com/static/tunelore_1200.png"';
      for (const property of ["og:image", "twitter:image"]) {
        expect(html).toMatch(
          new RegExp(
            `property="${property}"\\s+${image.replace(/\./g, "\\.")}`,
          ),
        );
      }
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
