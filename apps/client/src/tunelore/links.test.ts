import { describe, expect, it } from "vitest";

import { browserUrl } from "./links";

const URL_ = "https://www.eventim.de/event/korn-123/?affiliate=x&a=1";

describe("browserUrl", () => {
  it("keeps the url for in-app", () => {
    expect(browserUrl(URL_, "inapp")).toBe(URL_);
  });

  it.each([
    ["safari", `x-safari-${URL_}`],
    [
      "chrome",
      "googlechromes://www.eventim.de/event/korn-123/?affiliate=x&a=1",
    ],
    ["firefox", `firefox://open-url?url=${encodeURIComponent(URL_)}`],
    ["edge", `microsoft-edge-${URL_}`],
    ["brave", `brave://open-url?url=${encodeURIComponent(URL_)}`],
  ] as const)("rewrites for %s", (browser, expected) => {
    expect(browserUrl(URL_, browser)).toBe(expected);
  });

  it("uses the http scheme of Chrome for http urls", () => {
    expect(browserUrl("http://a.test/x", "chrome")).toBe(
      "googlechrome://a.test/x",
    );
  });

  it("leaves non-web urls alone", () => {
    expect(browserUrl("spotify:album:1", "firefox")).toBe("spotify:album:1");
  });
});
