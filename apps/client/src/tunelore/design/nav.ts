import type {
  SiderCategory,
  SiderLink,
} from "../../components/Layout/Sider/types";

const NO_NAV_ROUTES = ["/login", "/register"];
const DAY_MS = 24 * 60 * 60 * 1000;

/** Splits the nav into mobile tab-bar items and More-sheet items (account items last). */
export function splitNav(
  categories: SiderCategory[],
  isGuest: boolean,
): { tabs: SiderLink[]; more: SiderLink[] } {
  const items = categories
    .flatMap((c) => c.items)
    .filter((i) => !(isGuest && i.restrict === "guest"));
  const more = items.filter((i) => i.mobile === "more");
  return {
    tabs: items.filter((i) => i.mobile === "tab"),
    more: [
      ...more.filter((i) => i.section !== "account"),
      ...more.filter((i) => i.section === "account"),
    ],
  };
}

/** Badge text for a count: hidden at 0, capped at "9+". */
export function badgeLabel(n: number): string | null {
  if (n <= 0) return null;
  return n > 9 ? "9+" : String(n);
}

/** Releases whose YYYY-MM-DD date (UTC midnight) falls in (now - days, now]. */
export function countRecentReleases(
  releases: { releaseDate: string }[],
  now: Date,
  days = 7,
): number {
  const end = now.getTime();
  const start = end - days * DAY_MS;
  return releases.filter((r) => {
    const t = Date.parse(`${r.releaseDate.slice(0, 10)}T00:00:00Z`);
    return t > start && t <= end;
  }).length;
}

export function showNav(pathname: string): boolean {
  return !NO_NAV_ROUTES.includes(pathname);
}
