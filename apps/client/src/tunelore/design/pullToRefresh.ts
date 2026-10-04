/** Pull length (px, after resistance) that triggers a refresh on release. */
export const PULL_THRESHOLD = 70;
const PULL_MAX = 110;

/** Finger travel to indicator offset: half speed, capped, like native pull-to-refresh. */
export function pullOffset(dy: number): number {
  return dy <= 0 ? 0 : Math.min(dy * 0.5, PULL_MAX);
}

/**
 * A pull starts only at the top of the page, with no open sheet or dialog
 * (MUI locks body scroll then), and not inside a scrolled element.
 */
export function canStartPull(target: EventTarget | null): boolean {
  if (window.scrollY > 0) return false;
  if (document.body.style.overflow === "hidden") return false;
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body) {
    if (el.scrollTop > 0) return false;
    el = el.parentElement;
  }
  return true;
}

/** Installed web app. Browser tabs have their own pull-to-refresh. */
export function isStandalone(): boolean {
  return (
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches
  );
}
