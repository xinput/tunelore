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

// Seating zones and premium areas Eventim sells as separate products of the
// same show ("Loge / Premiumbereich - koRn - EURO TOUR 2026").
const SEATING_RE =
  /\b(logen?\w*|premium\w*|sitzpl(atz|ätze)|stehpl(atz|ätze)|innenraum|tribüne|business[\s-]*seats?|golden[\s-]*circle|front[\s-]*of[\s-]*stage)/i;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function withoutNames(
  eventName: string | null | undefined,
  names: string[],
): string {
  let rest = eventName ?? "";
  for (const name of names) {
    const trimmed = name.trim();
    if (trimmed)
      rest = rest.replace(new RegExp(escapeRegExp(trimmed), "gi"), " ");
  }
  return rest;
}

/**
 * True when the product name looks like an add-on. Artist and performer names
 * are removed first, so a band called "Tokio Hotel" is not an add-on.
 */
export function isAddonProduct(
  eventName: string | null | undefined,
  names: string[] = [],
): boolean {
  const rest = withoutNames(eventName, names);
  if (STRONG_RE.test(rest)) return true;
  return AMBIGUOUS_RE.test(rest) && !TOURISH_RE.test(rest);
}

/**
 * True when the product is one seating zone or premium area of a show. It is
 * still the concert, but the plain show product is the better listing.
 */
export function isSeatingProduct(
  eventName: string | null | undefined,
  names: string[] = [],
): boolean {
  return SEATING_RE.test(withoutNames(eventName, names));
}
