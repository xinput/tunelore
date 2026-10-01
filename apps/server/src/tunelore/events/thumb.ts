type ImageLike = { url?: string; ratio?: string; width?: number };

/** Pick a small thumbnail url from a provider image field (array, object or string). */
export function pickThumbUrl(images: unknown): string | null {
  if (!images) return null;
  if (typeof images === "string") return images || null;
  if (!Array.isArray(images)) return (images as ImageLike).url || null;
  if (images.length === 0) return null;
  const sorted = [...(images as ImageLike[])].sort(
    (a, b) => (a.width || 9999) - (b.width || 9999),
  );
  const preferred = sorted.find((i) => i.ratio === "4_3" || i.ratio === "3_2");
  return (preferred || sorted[0])?.url || null;
}

/** Parse a coordinate; missing or invalid gives null (never 0). */
export function parseCoord(value: unknown): number | null {
  const n = parseFloat(String(value));
  return Number.isNaN(n) ? null : n;
}
