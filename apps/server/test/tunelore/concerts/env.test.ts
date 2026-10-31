import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { concertsEnv } from "../../../src/tunelore/concerts/env";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("concertsEnv", () => {
  it("reads the setlist.fm key from the environment", () => {
    vi.stubEnv("SETLISTFM_API_KEY", "abc");
    expect(concertsEnv().setlistfmKey).toBe("abc");
  });

  it("reads the setlist.fm key from the _FILE path", () => {
    const file = join(mkdtempSync(join(tmpdir(), "sfm-")), "key");
    writeFileSync(file, "abc\n");
    vi.stubEnv("SETLISTFM_API_KEY", "");
    vi.stubEnv("SETLISTFM_API_KEY_FILE", file);
    expect(concertsEnv().setlistfmKey).toBe("abc");
  });

  it("has no key when nothing is set or the file is missing", () => {
    vi.stubEnv("SETLISTFM_API_KEY", "");
    vi.stubEnv("SETLISTFM_API_KEY_FILE", "/nonexistent/key");
    expect(concertsEnv().setlistfmKey).toBeUndefined();
  });

  it("strips trailing slash from DEGOOG_URL", () => {
    vi.stubEnv("DEGOOG_URL", "https://search.example/");
    expect(concertsEnv().degoogUrl).toBe("https://search.example");
  });
});
