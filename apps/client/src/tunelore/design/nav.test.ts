import { describe, expect, it } from "vitest";

import { badgeLabel, countRecentReleases, showNav, splitNav } from "./nav";
import { buildLinks } from "./navLinks";

const links = (items: { link: string }[]) => items.map((i) => i.link);

describe("splitNav", () => {
  it("puts the four main pages in the tab bar and the rest in More", () => {
    const { tabs, more } = splitNav(buildLinks(true), false);
    expect(links(tabs)).toEqual(["/", "/top/songs", "/releases", "/concerts"]);
    expect(links(more)).toEqual([
      "/sessions",
      "/all",
      "/wrapped",
      "/collaborative/affinity",
      "/share",
      "/settings/account",
      "/logout",
    ]);
  });

  it("hides guest-restricted pages from guests", () => {
    const { tabs, more } = splitNav(buildLinks(true), true);
    expect(links(tabs)).toEqual(["/", "/top/songs"]);
    expect(links(more)).not.toContain("/collaborative/affinity");
    expect(links(more)).not.toContain("/releases");
    expect(links(more)).not.toContain("/wrapped");
  });

  it("leaves Affinity out when affinity is disabled", () => {
    const { more } = splitNav(buildLinks(false), false);
    expect(links(more)).not.toContain("/collaborative/affinity");
  });
});

describe("buildLinks", () => {
  it("includes Wrapped under Listening with mobile more", () => {
    const listening = buildLinks(true).find((c) => c.label === "Listening");
    expect(listening?.items.find((i) => i.link === "/wrapped")).toMatchObject({
      label: "Wrapped",
      mobile: "more",
    });
  });
});

describe("badgeLabel", () => {
  it("hides the badge at 0, shows small counts, caps at 9+", () => {
    expect(badgeLabel(0)).toBeNull();
    expect(badgeLabel(5)).toBe("5");
    expect(badgeLabel(12)).toBe("9+");
  });
});

describe("countRecentReleases", () => {
  it("counts releases from the last 7 days, not future ones", () => {
    const now = new Date("2026-10-02T12:00:00Z");
    const releases = [
      "2026-10-01",
      "2026-09-26",
      "2026-09-25",
      "2026-10-09",
    ].map((releaseDate) => ({ releaseDate }));
    expect(countRecentReleases(releases, now)).toBe(2);
  });
});

describe("showNav", () => {
  it("hides navigation on the login and register pages", () => {
    expect(showNav("/login")).toBe(false);
    expect(showNav("/register")).toBe(false);
    expect(showNav("/")).toBe(true);
  });
});
