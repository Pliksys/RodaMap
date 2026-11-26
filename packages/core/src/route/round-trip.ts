/**
 * Rutas circulares desde un punto con BRouter (motor de "round trip").
 * El parámetro `roundTripDistance` funciona como un radio: la ruta sale
 * ~5,5–6 veces más larga. Se hace una primera petición estimada y una
 * segunda corrigiendo con la proporción obtenida.
 */
import type { RawRoutePoint } from './types';

export const BROUTER_URL = 'https://brouter.de/brouter';
/** Longitud de la ruta / radio pedido, medido empíricamente. */
export const ROUND_TRIP_FACTOR = 5.7;

export function roundTripUrl(
  origin: { lat: number; lon: number },
  radiusM: number,
  directionDeg: number,
  base = BROUTER_URL,
  profile = 'fastbike',
): string {
  const lonlats = `${origin.lon.toFixed(6)},${origin.lat.toFixed(6)}`;
  return `${base}?lonlats=${lonlats}&profile=${profile}&alternativeidx=0&format=geojson&engineMode=4&roundTripDistance=${Math.round(radiusM)}&direction=${Math.round(((directionDeg % 360) + 360) % 360)}`;
}

/** Radio inicial para una distancia objetivo. */
export const initialRadius = (targetM: number): number => targetM / ROUND_TRIP_FACTOR;

/** Radio corregido tras obtener una ruta de longitud `gotM` con radio `radiusM`. */
export const correctedRadius = (radiusM: number, gotM: number, targetM: number): number =>
  gotM > 0 ? (radiusM * targetM) / gotM : radiusM;

export interface BrouterResult {
  points: RawRoutePoint[];
  lengthM: number;
  ascentM: number;
}

/** Interpreta la respuesta GeoJSON de BRouter. */
export function parseBrouterGeoJson(json: unknown): BrouterResult {
  const f = (json as { features?: { properties?: Record<string, unknown>; geometry?: { coordinates?: number[][] } }[] })
    ?.features?.[0];
  const coords = f?.geometry?.coordinates;
  if (!coords || coords.length < 2) throw new Error('BRouter no devolvió una ruta');
  return {
    points: coords.map(([lon, lat, ele]) => (ele != null ? { lat: lat!, lon: lon!, ele } : { lat: lat!, lon: lon! })),
    lengthM: Number(f?.properties?.['track-length'] ?? 0),
    ascentM: Number(f?.properties?.['filtered ascend'] ?? 0),
  };
}

export type Fetcher = (url: string) => Promise<unknown>;

/**
 * Genera una ruta circular de unos `targetM` metros. `fetchJson` se inyecta
 * (en la app, fetch real; en tests, un simulado).
 */
export async function generateRoundTrip(
  origin: { lat: number; lon: number },
  targetM: number,
  directionDeg: number,
  fetchJson: Fetcher,
  base = BROUTER_URL,
): Promise<BrouterResult> {
  const r0 = initialRadius(targetM);
  const first = parseBrouterGeoJson(await fetchJson(roundTripUrl(origin, r0, directionDeg, base)));
  // Si ya está a menos de un 10 %, no hace falta corregir.
  if (Math.abs(first.lengthM - targetM) / targetM < 0.1) return first;
  const r1 = correctedRadius(r0, first.lengthM, targetM);
  const second = parseBrouterGeoJson(await fetchJson(roundTripUrl(origin, r1, directionDeg, base)));
  return Math.abs(second.lengthM - targetM) < Math.abs(first.lengthM - targetM) ? second : first;
}
