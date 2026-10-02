import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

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
