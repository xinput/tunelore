import { describe, expect, it } from "vitest";

import { lyricsNote, lyricsPreview } from "./lyrics";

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

describe("lyricsNote", () => {
  const feed = (data: Parameters<typeof lyricsNote>[0]["data"]) =>
    lyricsNote({ data, loading: false });

  it("tells a failed lookup from a song without lyrics", () => {
    expect(feed({ lyrics: null, failed: true })).toMatch(/could not be loaded/);
    expect(feed({ lyrics: null, failed: false })).toMatch(/No lyrics found/);
    expect(feed(null)).toMatch(/could not be loaded/);
    expect(lyricsNote({ data: null, loading: true })).toMatch(/Looking up/);
  });

  it("is null when there are lyrics, and names an instrumental", () => {
    const lyrics = { plain: "Hi", synced: false, instrumental: false };
    expect(feed({ lyrics, failed: false })).toBeNull();
    expect(
      feed({
        lyrics: { ...lyrics, plain: "", instrumental: true },
        failed: false,
      }),
    ).toBe("Instrumental");
  });
});
