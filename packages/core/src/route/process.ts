import { haversineDistance, initialBearing, type LatLng } from '../util/geo';
import type { ProcessedRoute, RawRoutePoint, RouteState } from './types';

export interface ProcessRouteOptions {
  /** Paso de remuestreo (m). */
  stepM?: number;
  /** Ventana del suavizado de elevación (m). */
  smoothingWindowM?: number;
  /** Ventana para calcular la pendiente (m). */
  gradeWindowM?: number;
  /** Pendiente máxima absoluta admitida (fracción). */
  maxAbsGrade?: number;
}

const DEFAULTS: Required<ProcessRouteOptions> = {
  stepM: 10,
  smoothingWindowM: 60,
  gradeWindowM: 40,
  maxAbsGrade: 0.25,
};

/** Distancia por debajo de la cual dos puntos consecutivos se consideran duplicados. */
const DUPLICATE_EPS_M = 0.5;
/** Distancia de anticipación para calcular el rumbo (suaviza zigzags del GPS). */
const BEARING_LOOKAHEAD_M = 25;

export class RouteProcessingError extends Error {}

/**
 * Convierte los puntos crudos de un archivo en una ruta lista para rodar:
 * elimina duplicados, rellena elevaciones ausentes, remuestrea a paso fijo,
 * suaviza la elevación y calcula pendiente, desnivel y bbox.
 */
export function processRoute(raw: RawRoutePoint[], options: ProcessRouteOptions = {}): ProcessedRoute {
  const opts = { ...DEFAULTS, ...options };

  // 1. Limpieza: coordenadas válidas y sin duplicados consecutivos.
  const pts: RawRoutePoint[] = [];
  for (const p of raw) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    if (Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) continue;
    const prev = pts[pts.length - 1];
    if (prev && haversineDistance(prev, p) < DUPLICATE_EPS_M) continue;
    pts.push(p);
  }
  if (pts.length < 2) throw new RouteProcessingError('La ruta necesita al menos dos puntos distintos');

  // 2. Distancia acumulada.
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + haversineDistance(pts[i - 1]!, pts[i]!));
  const total = cum[cum.length - 1]!;

  // 3. Elevación: rellenar huecos interpolando por distancia.
  const { ele: rawEle, hasElevation } = fillElevation(pts, cum);

  // 4. Remuestreo a paso fijo (incluye el último punto exacto).
  const lat: number[] = [];
  const lon: number[] = [];
  const eleRes: number[] = [];
  const dist: number[] = [];
  let seg = 0;
  const n = Math.floor(total / opts.stepM);
  for (let k = 0; k <= n + 1; k++) {
    const d = k <= n ? k * opts.stepM : total;
    if (k === n + 1 && total - n * opts.stepM < 1e-6) break;
    while (seg < pts.length - 2 && cum[seg + 1]! < d) seg++;
    const d0 = cum[seg]!;
    const d1 = cum[seg + 1]!;
    const t = d1 > d0 ? Math.min(1, Math.max(0, (d - d0) / (d1 - d0))) : 0;
    const a = pts[seg]!;
    const b = pts[seg + 1]!;
    lat.push(a.lat + (b.lat - a.lat) * t);
    lon.push(a.lon + (b.lon - a.lon) * t);
    eleRes.push(rawEle[seg]! + (rawEle[seg + 1]! - rawEle[seg]!) * t);
    dist.push(d);
  }

  // 5. Suavizado de elevación (media móvil centrada).
  const halfSmooth = Math.max(0, Math.round(opts.smoothingWindowM / opts.stepM / 2));
  const ele = movingAverage(eleRes, halfSmooth);

  // 6. Pendiente con ventana centrada.
  const halfGrade = Math.max(1, Math.round(opts.gradeWindowM / opts.stepM / 2));
  const grade: number[] = new Array(ele.length);
  for (let i = 0; i < ele.length; i++) {
    const i0 = Math.max(0, i - halfGrade);
    const i1 = Math.min(ele.length - 1, i + halfGrade);
    const dd = dist[i1]! - dist[i0]!;
    const g = dd > 0 ? (ele[i1]! - ele[i0]!) / dd : 0;
    grade[i] = clamp(g, -opts.maxAbsGrade, opts.maxAbsGrade);
  }

  // 7. Estadísticas.
  let ascent = 0;
  let descent = 0;
  let minEle = Infinity;
  let maxEle = -Infinity;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (let i = 0; i < ele.length; i++) {
    const e = ele[i]!;
    if (i > 0) {
      const de = e - ele[i - 1]!;
      if (de > 0) ascent += de;
      else descent -= de;
    }
    minEle = Math.min(minEle, e);
    maxEle = Math.max(maxEle, e);
    west = Math.min(west, lon[i]!);
    east = Math.max(east, lon[i]!);
    south = Math.min(south, lat[i]!);
    north = Math.max(north, lat[i]!);
  }

  return {
    version: 1,
    stepM: opts.stepM,
    lat,
    lon,
    ele,
    dist,
    grade,
    totalDistanceM: total,
    totalAscentM: ascent,
    totalDescentM: descent,
    minEleM: minEle,
    maxEleM: maxEle,
    hasElevation,
    bbox: [west, south, east, north],
  };
}

function fillElevation(pts: RawRoutePoint[], cum: number[]): { ele: number[]; hasElevation: boolean } {
  const known: number[] = [];
  pts.forEach((p, i) => {
    if (p.ele !== undefined && Number.isFinite(p.ele)) known.push(i);
  });
  if (known.length === 0) return { ele: pts.map(() => 0), hasElevation: false };
  const ele: number[] = new Array(pts.length);
  let k = 0;
  for (let i = 0; i < pts.length; i++) {
    while (k < known.length - 1 && known[k + 1]! <= i) k++;
    const a = known[k]!;
    if (i <= known[0]!) {
      ele[i] = pts[known[0]!]!.ele!;
    } else if (i >= known[known.length - 1]!) {
      ele[i] = pts[known[known.length - 1]!]!.ele!;
    } else {
      const b = known[k + 1]!;
      const ea = pts[a]!.ele!;
      const eb = pts[b]!.ele!;
      const span = cum[b]! - cum[a]!;
      ele[i] = span > 0 ? ea + ((eb - ea) * (cum[i]! - cum[a]!)) / span : ea;
    }
  }
  return { ele, hasElevation: true };
}

/**
 * Media móvil centrada. En los extremos la ventana se encoge de forma
 * simétrica, así los puntos inicial y final se conservan y una rampa
 * lineal no se deforma.
 */
export function movingAverage(values: number[], half: number): number[] {
  if (half <= 0) return values.slice();
  const prefix = [0];
  for (const v of values) prefix.push(prefix[prefix.length - 1]! + v);
  const last = values.length - 1;
  return values.map((_, i) => {
    const h = Math.min(half, i, last - i);
    const a = i - h;
    const b = i + h;
    return (prefix[b + 1]! - prefix[a]!) / (b - a + 1);
  });
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function indexAt(route: ProcessedRoute, d: number): { i: number; t: number } {
  const last = route.dist.length - 1;
  if (d <= 0) return { i: 0, t: 0 };
  if (d >= route.totalDistanceM) return { i: last - 1, t: 1 };
  const i = Math.min(last - 1, Math.floor(d / route.stepM));
  const d0 = route.dist[i]!;
  const d1 = route.dist[i + 1]!;
  return { i, t: d1 > d0 ? (d - d0) / (d1 - d0) : 0 };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Posición (lat/lon) en una distancia de la ruta. */
export function positionAt(route: ProcessedRoute, distanceM: number): LatLng {
  const { i, t } = indexAt(route, distanceM);
  return {
    lat: lerp(route.lat[i]!, route.lat[i + 1]!, t),
    lon: lerp(route.lon[i]!, route.lon[i + 1]!, t),
  };
}

/** Estado completo de la ruta en una distancia (se recorta a [0, total]). */
export function routeStateAt(route: ProcessedRoute, distanceM: number): RouteState {
  const d = clamp(distanceM, 0, route.totalDistanceM);
  const { i, t } = indexAt(route, d);
  const pos = positionAt(route, d);
  // Rumbo mirando hacia delante; al final se mira desde atrás.
  const ahead = Math.min(route.totalDistanceM, d + BEARING_LOOKAHEAD_M);
  const from = ahead - d < 1 ? positionAt(route, Math.max(0, d - BEARING_LOOKAHEAD_M)) : pos;
  const to = ahead - d < 1 ? pos : positionAt(route, ahead);
  return {
    ...pos,
    distanceM: d,
    eleM: lerp(route.ele[i]!, route.ele[i + 1]!, t),
    grade: lerp(route.grade[i]!, route.grade[i + 1]!, t),
    bearingDeg: initialBearing(from, to),
  };
}

/** Geometría de la ruta como GeoJSON LineString ([lon, lat]). */
export function routeToLineString(route: ProcessedRoute): { type: 'LineString'; coordinates: [number, number][] } {
  return { type: 'LineString', coordinates: route.lat.map((la, i) => [route.lon[i]!, la]) };
}

/**
 * Perfil de elevación reducido a `maxPoints` puntos (para dibujar gráficas
 * sin procesar miles de puntos).
 */
export function elevationProfile(route: ProcessedRoute, maxPoints = 300): { d: number; e: number }[] {
  const n = route.dist.length;
  const stride = Math.max(1, Math.ceil(n / maxPoints));
  const out: { d: number; e: number }[] = [];
  for (let i = 0; i < n; i += stride) out.push({ d: route.dist[i]!, e: route.ele[i]! });
  if (out[out.length - 1]!.d !== route.dist[n - 1]) out.push({ d: route.dist[n - 1]!, e: route.ele[n - 1]! });
  return out;
}
