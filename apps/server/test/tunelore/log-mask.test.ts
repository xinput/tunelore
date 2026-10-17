import { describe, expect, it } from "vitest";

import { maskLoggedUrl } from "../../src/app";

describe("maskLoggedUrl", () => {
  it("masks the public share token on every path", () => {
    expect(maskLoggedUrl("/spotify/top/songs?token=abc&nb=10")).toBe(
      "/spotify/top/songs?token=MASKED&nb=10",
    );
    expect(maskLoggedUrl("/me?token=abc")).toBe("/me?token=MASKED");
  });

  it("still masks the OAuth code only on the callback", () => {
    expect(maskLoggedUrl("/oauth/spotify/callback?code=c&state=s")).toBe(
      "/oauth/spotify/callback?code=MASKED&state=s",
    );
    expect(maskLoggedUrl("/search/x?code=c")).toBe("/search/x?code=c");
  });
});
