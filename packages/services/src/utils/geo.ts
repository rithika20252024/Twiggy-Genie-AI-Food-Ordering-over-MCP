const EARTH_RADIUS_KM = 6371;

/**
 * Haversine formula — great-circle distance between two coordinates in km.
 */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return EARTH_RADIUS_KM * c;
}

/**
 * Delivery ETA in minutes.
 * = prep_minutes + ceil(distance_km / 30 km/h * 60 min/h)
 */
export function computeEta(
  prepMinutes: number,
  restaurantLat: number,
  restaurantLng: number,
  userLat: number,
  userLng: number
): number {
  const distanceKm = haversineKm(restaurantLat, restaurantLng, userLat, userLng);
  const travelMinutes = Math.ceil((distanceKm / 30) * 60);
  return prepMinutes + travelMinutes;
}
