/** Utilidades geodésicas básicas (esfera WGS84 media). */

export interface LatLng {
  lat: number;
  lon: number;
}

export const EARTH_RADIUS_M = 6_371_008.8;

export const toRad = (deg: number): number => (deg * Math.PI) / 180;
export const toDeg = (rad: number): number => (rad * 180) / Math.PI;

/** Distancia ortodrómica en metros (fórmula del haversine). */
export function haversineDistance(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Rumbo inicial de a hacia b, en grados [0, 360). 0 = norte, 90 = este. */
export function initialBearing(a: LatLng, b: LatLng): number {
  const φ1 = toRad(a.lat);
  const φ2 = toRad(b.lat);
  const Δλ = toRad(b.lon - a.lon);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return normalizeAngle(toDeg(Math.atan2(y, x)));
}

/** Interpolación lineal en lat/lon (válida para segmentos cortos, < pocos km). */
export function interpolateLatLng(a: LatLng, b: LatLng, t: number): LatLng {
  return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
}

/** Normaliza un ángulo a [0, 360). */
export function normalizeAngle(deg: number): number {
  const r = deg % 360;
  return r < 0 ? r + 360 : r;
}

/** Diferencia angular más corta de `from` a `to`, en (-180, 180]. */
export function shortestAngleDelta(from: number, to: number): number {
  let d = normalizeAngle(to) - normalizeAngle(from);
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/**
 * Suavizado exponencial de un rumbo respetando el paso por 0/360.
 * `tauS` es la constante de tiempo: mayor = cámara más tranquila.
 */
export function smoothBearing(current: number, target: number, dtS: number, tauS: number): number {
  if (tauS <= 0) return normalizeAngle(target);
  const alpha = 1 - Math.exp(-dtS / tauS);
  return normalizeAngle(current + shortestAngleDelta(current, target) * alpha);
}
