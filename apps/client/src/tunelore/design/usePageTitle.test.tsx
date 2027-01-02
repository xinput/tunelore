// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { usePageTitle } from "./usePageTitle";

afterEach(cleanup);

describe("usePageTitle", () => {
  it("names the tab after the page and follows changes", () => {
    const { rerender, unmount } = renderHook(({ t }) => usePageTitle(t), {
      initialProps: { t: "Top songs" as string | undefined },
    });
    expect(document.title).toBe("Top songs · Tunelore");
    rerender({ t: "Releases" });
    expect(document.title).toBe("Releases · Tunelore");
    unmount();
    expect(document.title).toBe("Tunelore");
  });

  it("falls back to the app name while the title is unknown", () => {
    renderHook(() => usePageTitle(undefined));
    expect(document.title).toBe("Tunelore");
  });
});
