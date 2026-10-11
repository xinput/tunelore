import { afterEach, describe, expect, it, vi } from "vitest";

import { shareOrDownload } from "./share";

vi.mock("modern-screenshot", () => ({ domToBlob: vi.fn() }));

const blob = new Blob(["png"], { type: "image/png" });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("shareOrDownload", () => {
  it("reports a share the browser blocks for lack of a fresh tap", async () => {
    vi.stubGlobal("navigator", {
      canShare: () => true,
      share: vi.fn(async () => {
        throw new DOMException("no activation", "NotAllowedError");
      }),
    });
    expect(await shareOrDownload(blob, "a.png", "t")).toBe("blocked");
  });

  it("treats a cancelled share as cancelled", async () => {
    vi.stubGlobal("navigator", {
      canShare: () => true,
      share: vi.fn(async () => {
        throw new DOMException("cancel", "AbortError");
      }),
    });
    expect(await shareOrDownload(blob, "a.png", "t")).toBe("cancelled");
  });
});
