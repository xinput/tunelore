import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const clientDir = join(__dirname, "../../..");
const html = readFileSync(join(clientDir, "public/index.html"), "utf8");
const variables = readFileSync(
  join(clientDir, "scripts/run/variables.sh"),
  "utf8",
);

function directive(name: string): string {
  return html.match(new RegExp(`${name} ([^;]*);`))?.[1] ?? "";
}

// The Wrapped slide export (modern-screenshot) renders the slide as a
// data: SVG image and fetches artwork from Spotify's CDN. A CSP without
// these made Share fail silently in production (v0.1.28).
describe("CSP for the Wrapped slide export", () => {
  it("lets images load from data: and blob: URLs", () => {
    expect(directive("img-src")).toContain("data:");
    expect(directive("img-src")).toContain("blob:");
  });

  it("keeps Spotify's image CDNs in connect-src after the runtime rewrite", () => {
    const rewrite = variables
      .split("\n")
      .find((l) => l.includes("connect-src") && l.startsWith("sed"));
    expect(rewrite).toContain("https://*.scdn.co");
    expect(rewrite).toContain("https://*.spotifycdn.com");
  });
});
