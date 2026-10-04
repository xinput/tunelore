import { useSyncExternalStore } from "react";

/**
 * Installed iOS web apps open links in an in-app Safari sheet and cannot reach
 * the default browser. Each browser's own URL scheme can open it instead.
 */
export type LinkBrowser =
  | "inapp"
  | "safari"
  | "chrome"
  | "firefox"
  | "edge"
  | "brave";

export const LINK_BROWSERS: { value: LinkBrowser; label: string }[] = [
  { value: "inapp", label: "In-app" },
  { value: "safari", label: "Safari" },
  { value: "chrome", label: "Chrome" },
  { value: "firefox", label: "Firefox" },
  { value: "edge", label: "Edge" },
  { value: "brave", label: "Brave" },
];

/** Rewrite an http(s) url so iOS opens it in the chosen browser. */
export function browserUrl(url: string, browser: LinkBrowser): string {
  const m = /^(https?):\/\/(.*)$/i.exec(url);
  if (!m) return url;
  const scheme = m[1]!.toLowerCase();
  const rest = m[2]!;
  const plain = `${scheme}://${rest}`;
  switch (browser) {
    case "safari":
      return `x-safari-${plain}`;
    case "chrome":
      return `${scheme === "https" ? "googlechromes" : "googlechrome"}://${rest}`;
    case "firefox":
      return `firefox://open-url?url=${encodeURIComponent(plain)}`;
    case "edge":
      return `microsoft-edge-${plain}`;
    case "brave":
      return `brave://open-url?url=${encodeURIComponent(plain)}`;
    default:
      return url;
  }
}

/** True when running as a web app installed to the iOS home screen. */
export function isIosStandalone(): boolean {
  return (
    typeof navigator !== "undefined" &&
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

// Per device: the browsers installed differ between devices.
const STORAGE_KEY = "tunelore.linkBrowser";
const listeners = new Set<() => void>();

function readBrowser(): LinkBrowser {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (LINK_BROWSERS.some((b) => b.value === v)) return v as LinkBrowser;
  } catch {
    // Storage blocked: fall back to the default
  }
  return "inapp";
}

export function setLinkBrowser(browser: LinkBrowser): void {
  try {
    localStorage.setItem(STORAGE_KEY, browser);
  } catch {
    // Storage blocked: the choice lasts until reload
  }
  current = browser;
  listeners.forEach((l) => l());
}

let current: LinkBrowser | null = null;

function snapshot(): LinkBrowser {
  current ??= readBrowser();
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLinkBrowser(): LinkBrowser {
  return useSyncExternalStore(subscribe, snapshot, () => "inapp");
}

/**
 * Props for an external link. In the installed iOS app with a browser chosen,
 * the link uses that browser's scheme and opens in place (a new window would
 * leave an empty in-app sheet behind).
 */
export function useExternalLink(): (url: string) => {
  href: string;
  target?: string;
  rel?: string;
} {
  const browser = useLinkBrowser();
  const rewrite = browser !== "inapp" && isIosStandalone();
  return (url) =>
    rewrite
      ? { href: browserUrl(url, browser) }
      : { href: url, target: "_blank", rel: "noreferrer" };
}
