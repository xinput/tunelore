/**
 * Eventim sells parking, VIP, meet & greet and similar extras as separate
 * products named after the show. They are never the concert itself.
 */
// Never part of a real concert name. No leading \b so German compounds
// (Fanpaket, Hotelpaket, Premiumpackage) are caught too.
const STRONG_RE =
  /(park[\s-]*(ticket|platz|plätze|ing)|\bparken\b|\bvip\b|meet\s*(&|and|\+|und)\s*greet|early[\s-]*entry|side[\s-]*stage|trikot|fast[\s-]*lane|\bshuttle\b|paket\b|packages?\b|upgrade)/i;
// Words that also occur in real tour or event names ("Hotel Diablo Tour").
const AMBIGUOUS_RE = /\b(hotel|lounge|hospitality|merch(andise)?)\b/i;
const TOURISH_RE =
  /\b(tour|tournee|live|konzert|concert|festival|open[\s-]?air|show)\b/i;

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
  if (STRONG_RE.test(rest)) return true;
  return AMBIGUOUS_RE.test(rest) && !TOURISH_RE.test(rest);
}
