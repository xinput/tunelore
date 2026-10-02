/**
 * Eventim sells parking, VIP, meet & greet and similar extras as separate
 * products named after the show. They are never the concert itself.
 */
const ADDON_RE =
  /\b(park[\s-]*(ticket|platz|plätze|ing)|parken|vip|meet\s*(&|and|\+|und)\s*greet|packages?|paket|upgrade|early[\s-]*entry|side[\s-]*stage|hotel|merch(andise)?|shuttle|fast[\s-]*lane|hospitality|lounge|trikot)\b/i;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * True when the product name looks like an add-on. Artist and performer names
 * are removed first, so a band called "Tokio Hotel" is not an add-on.
 */
export function isAddonProduct(
  eventName: string | null | undefined,
  names: string[] = [],
): boolean {
  let rest = eventName ?? "";
  for (const name of names) {
    const trimmed = name.trim();
    if (trimmed)
      rest = rest.replace(new RegExp(escapeRegExp(trimmed), "gi"), " ");
  }
  return ADDON_RE.test(rest);
}
