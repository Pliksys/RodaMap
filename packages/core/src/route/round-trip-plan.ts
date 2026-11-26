/**
 * Planificación de rutas circulares: varias candidatas (direcciones), objetivo
 * de desnivel, objetivo de tiempo y reintentos ante errores del servidor.
 */
import { steadyStateSpeed, type BikePhysicsParams } from '../physics/bike-model';
import {
  BROUTER_URL,
  correctedRadius,
  initialRadius,
  parseBrouterGeoJson,
  roundTripUrl,
  type BrouterResult,
  type Fetcher,
} from './round-trip';

export interface RoundTripGoal {
  /** Distancia objetivo (m). */
  targetM: number;
  /** Desnivel positivo objetivo (m); null = cualquiera. */
  targetAscentM: number | null;
  /** Dirección inicial (grados). */
  directionDeg: number;
}

/** Desniveles orientativos por terreno (m por km). */
export const TERRAIN_M_PER_KM = { llano: 3, ondulado: 10, montaña: 22 } as const;
export type Terrain = keyof typeof TERRAIN_M_PER_KM;

/** Puntuación de una candidata: error relativo de distancia + de desnivel (menor = mejor). */
export function scoreCandidate(c: { lengthM: number; ascentM: number }, goal: Pick<RoundTripGoal, 'targetM' | 'targetAscentM'>): number {
  const dist = Math.abs(c.lengthM - goal.targetM) / goal.targetM;
  if (goal.targetAscentM == null) return dist;
  const asc = Math.abs(c.ascentM - goal.targetAscentM) / Math.max(goal.targetAscentM, 100);
  return dist + 1.5 * asc;
}

/**
 * Tiempo estimado (s) para una ruta de `distanceM` con `ascentM` de desnivel,
 * modelándola como mitad subida y mitad bajada con pendiente uniforme.
 */
export function estimateTimeForDistance(distanceM: number, ascentM: number, powerW: number, physics: BikePhysicsParams): number {
  const half = distanceM / 2;
  const grade = half > 0 ? Math.min(0.15, ascentM / half) : 0;
  const up = Math.max(1, steadyStateSpeed(powerW, grade, physics));
  const down = Math.max(1, steadyStateSpeed(powerW, -grade, physics));
  return half / up + half / down;
}

/** Distancia (m) que se recorre en `seconds` con ese desnivel por km (bisección). */
export function distanceForDuration(seconds: number, ascentPerKm: number, powerW: number, physics: BikePhysicsParams): number {
  let lo = 1000;
  let hi = 400_000;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const t = estimateTimeForDistance(mid, (mid / 1000) * ascentPerKm, powerW, physics);
    if (t < seconds) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export class RoundTripError extends Error {}

/** Petición con reintentos: si falla, prueba girando la dirección. */
async function requestWithRetry(
  origin: { lat: number; lon: number },
  radiusM: number,
  directionDeg: number,
  fetchJson: Fetcher,
  base: string,
  retries: number,
): Promise<BrouterResult> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return parseBrouterGeoJson(await fetchJson(roundTripUrl(origin, radiusM, directionDeg + attempt * 25, base)));
    } catch (e) {
      lastErr = e;
    }
  }
  throw new RoundTripError(lastErr instanceof Error ? lastErr.message : String(lastErr));
}

/** Una candidata en una dirección, con calibración de distancia en dos pasos. */
async function candidate(
  origin: { lat: number; lon: number },
  targetM: number,
  directionDeg: number,
  fetchJson: Fetcher,
  base: string,
  retries: number,
): Promise<BrouterResult> {
  const r0 = initialRadius(targetM);
  const first = await requestWithRetry(origin, r0, directionDeg, fetchJson, base, retries);
  if (Math.abs(first.lengthM - targetM) / targetM < 0.1) return first;
  try {
    const second = await requestWithRetry(origin, correctedRadius(r0, first.lengthM, targetM), directionDeg, fetchJson, base, retries);
    return Math.abs(second.lengthM - targetM) < Math.abs(first.lengthM - targetM) ? second : first;
  } catch {
    return first;
  }
}

export interface PlanOptions {
  /** Direcciones a probar (con objetivo de desnivel conviene más de una). */
  candidates?: number;
  retries?: number;
  base?: string;
}

/**
 * Genera candidatas en direcciones repartidas y devuelve la que mejor cumple
 * distancia y desnivel. Falla sólo si fallan todas.
 */
export async function planRoundTrip(
  origin: { lat: number; lon: number },
  goal: RoundTripGoal,
  fetchJson: Fetcher,
  opts: PlanOptions = {},
): Promise<BrouterResult & { directionDeg: number }> {
  const n = Math.max(1, opts.candidates ?? (goal.targetAscentM == null ? 1 : 3));
  const base = opts.base ?? BROUTER_URL;
  const retries = opts.retries ?? 2;
  let best: (BrouterResult & { directionDeg: number }) | null = null;
  let lastErr: unknown;
  // Secuencial para no saturar el servidor público.
  for (let i = 0; i < n; i++) {
    const dir = (goal.directionDeg + (360 / n) * i) % 360;
    try {
      const c = await candidate(origin, goal.targetM, dir, fetchJson, base, retries);
      if (!best || scoreCandidate(c, goal) < scoreCandidate(best, goal)) best = { ...c, directionDeg: dir };
    } catch (e) {
      lastErr = e;
    }
  }
  if (!best) {
    const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
    throw new RoundTripError(`No se pudo generar la ruta: ${msg}`);
  }
  return best;
}
