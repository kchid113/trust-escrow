/**
 * Evidentiary verification helpers:
 * - Haversine distance in meters between submitted GPS and target pickup/dropoff coordinates
 * - Advisory proximity evaluation (soft signal, never brittle silent lock)
 */
export function haversineDistanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
}

export function evaluateGpsProximity(params: {
  submitted: { lat: number; lng: number };
  target?: { lat: number; lng: number } | null;
  maxDistanceMeters?: number;
}): {
  distanceMeters: number | null;
  withinRadius: boolean;
  advisoryLabel: string;
} {
  if (!params.target) {
    return {
      distanceMeters: null,
      withinRadius: true,
      advisoryLabel: "Coordinates recorded",
    };
  }
  const distanceMeters = haversineDistanceMeters(params.submitted, params.target);
  const limit = params.maxDistanceMeters ?? 800;
  const withinRadius = distanceMeters <= limit;
  const miles = (distanceMeters / 1609.34).toFixed(2);
  return {
    distanceMeters,
    withinRadius,
    advisoryLabel: withinRadius
      ? `${miles} mi from target (Within geofence)`
      : `${miles} mi from target (Outside ${limit}m advisory radius)`,
  };
}
