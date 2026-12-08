/**
 * Great-circle distance helpers for the matching engine.
 * Pure functions, no external services, no map APIs.
 */

const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;

/** Haversine distance between two WGS-84 coordinates, in kilometres. */
export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dPhi = (lat2 - lat1) * DEG_TO_RAD;
  const dLambda = (lon2 - lon1) * DEG_TO_RAD;

  const sinHalfPhi = Math.sin(dPhi / 2);
  const sinHalfLambda = Math.sin(dLambda / 2);
  const a =
    sinHalfPhi * sinHalfPhi +
    Math.cos(phi1) * Math.cos(phi2) * sinHalfLambda * sinHalfLambda;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_KM * c;
}

/**
 * Contract §4 location bands:
 * ≤1 km → 1.0, ≤5 km → 0.7, ≤20 km → 0.35, ≤100 km → 0.1, else 0.
 */
export function locationScoreForDistance(km: number): number {
  if (!Number.isFinite(km) || km < 0) return 0;
  if (km <= 1) return 1;
  if (km <= 5) return 0.7;
  if (km <= 20) return 0.35;
  if (km <= 100) return 0.1;
  return 0;
}

/** True when both coordinates are usable finite numbers. */
export function hasCoordinates(
  lat: number | null | undefined,
  lon: number | null | undefined,
): boolean {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  );
}
