import { describe, expect, it } from "vitest";

import { lyricsPreview } from "./lyrics";

const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i}`);

describe("lyricsPreview", () => {
  it("keeps short lyrics whole", () => {
    const text = lines(17).join("\n");
    expect(lyricsPreview(text, 16)).toEqual({ text, cut: false });
  });

  it("cuts long lyrics at the line limit", () => {
    const out = lyricsPreview(lines(40).join("\n"), 16);
    expect(out.cut).toBe(true);
    expect(out.text.split("\n")).toHaveLength(16);
  });

  it("prefers a stanza break near the limit", () => {
    const text = [...lines(12), "", ...lines(30)].join("\n");
    const out = lyricsPreview(text, 16);
    expect(out.text.split("\n")).toHaveLength(12);
  });
});
