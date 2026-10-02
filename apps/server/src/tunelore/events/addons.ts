/** Eventim sells parking, VIP and similar extras as separate products named after the show. */
const ADDON_RE =
  /^\s*(park[\s-]*(ticket|platz|plätze|ing)|parken|vip\b|upgrade|hotel|merch|shuttle|fast[\s-]*lane|early[\s-]*entry)/i;

export function isAddonProduct(eventName: string | null | undefined): boolean {
  return ADDON_RE.test(eventName ?? "");
}
