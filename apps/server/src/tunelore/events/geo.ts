import type { TlEvent } from "../models";

export type WatchedArtist = { id: string; name: string };

export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** False when the venue has no coordinates. */
export function withinRadius(
  e: Pick<TlEvent, "venueLat" | "venueLon">,
  lat: number,
  lon: number,
  radiusKm: number,
): boolean {
  if (e.venueLat === null || e.venueLon === null) return false;
  return haversineKm(lat, lon, e.venueLat, e.venueLon) <= radiusKm;
}
