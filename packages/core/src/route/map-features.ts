import { positionAt } from './process';
import type { ProcessedRoute } from './types';

type Coord = [number, number];

/** Colores por pendiente (de bajada a muro), compartidos por mapa y leyenda. */
export const GRADE_COLORS: readonly { upTo: number; color: string; label: string }[] = [
  { upTo: -0.02, color: '#60a5fa', label: 'bajada' },
  { upTo: 0.02, color: '#34d399', label: '< 2 %' },
  { upTo: 0.04, color: '#a3e635', label: '2–4 %' },
  { upTo: 0.06, color: '#facc15', label: '4–6 %' },
  { upTo: 0.08, color: '#fb923c', label: '6–8 %' },
  { upTo: 0.1, color: '#ef4444', label: '8–10 %' },
  { upTo: Infinity, color: '#c026d3', label: '> 10 %' },
];

export function gradeColor(grade: number): string {
  return (GRADE_COLORS.find((g) => grade < g.upTo) ?? GRADE_COLORS[GRADE_COLORS.length - 1]!).color;
}

export interface GradeSegment {
  coordinates: Coord[];
  grade: number;
  color: string;
}

/**
 * Trocea la ruta en tramos de ~`chunkM` metros con su pendiente media y color.
 * Tramos seguidos del mismo color se juntan para tener menos líneas.
 */
export function gradeSegments(route: ProcessedRoute, chunkM = 100): GradeSegment[] {
  const n = route.lat.length;
  const step = Math.max(1, Math.round(chunkM / route.stepM));
  const out: GradeSegment[] = [];
  for (let a = 0; a < n - 1; a += step) {
    const b = Math.min(n - 1, a + step);
    const len = route.dist[b]! - route.dist[a]!;
    const grade = len > 0 ? (route.ele[b]! - route.ele[a]!) / len : 0;
    const color = gradeColor(grade);
    const coords: Coord[] = [];
    for (let i = a; i <= b; i++) coords.push([route.lon[i]!, route.lat[i]!]);
    const prev = out[out.length - 1];
    if (prev && prev.color === color) {
      // Mismo color: se alarga el tramo anterior (la pendiente queda como media ponderada aproximada).
      prev.coordinates.push(...coords.slice(1));
      prev.grade = (prev.grade + grade) / 2;
    } else {
      out.push({ coordinates: coords, grade, color });
    }
  }
  return out;
}

/** Trozo de la ruta entre dos distancias (para pintar lo ya recorrido). */
export function routeSlice(route: ProcessedRoute, fromM: number, toM: number): Coord[] {
  const a = Math.max(0, Math.min(fromM, route.totalDistanceM));
  const b = Math.max(a, Math.min(toM, route.totalDistanceM));
  const start = positionAt(route, a);
  const end = positionAt(route, b);
  const coords: Coord[] = [[start.lon, start.lat]];
  const i0 = Math.ceil(a / route.stepM);
  for (let i = i0; i < route.dist.length && route.dist[i]! < b; i++) {
    if (route.dist[i]! > a) coords.push([route.lon[i]!, route.lat[i]!]);
  }
  coords.push([end.lon, end.lat]);
  return coords;
}

export interface KmMarker {
  distanceM: number;
  lat: number;
  lon: number;
  label: string;
}

/** Marcas de kilómetro: cada 1, 5 o 10 km según lo larga que sea la ruta. */
export function kmMarkers(route: ProcessedRoute): KmMarker[] {
  const km = route.totalDistanceM / 1000;
  const every = km <= 30 ? 1 : km <= 100 ? 5 : 10;
  const out: KmMarker[] = [];
  for (let k = every; k * 1000 < route.totalDistanceM - 100; k += every) {
    const p = positionAt(route, k * 1000);
    out.push({ distanceM: k * 1000, lat: p.lat, lon: p.lon, label: `${k}` });
  }
  return out;
}
