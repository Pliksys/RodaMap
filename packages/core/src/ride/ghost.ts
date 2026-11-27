/**
 * "Fantasma": una actividad anterior en la misma ruta contra la que se compite.
 * Sólo hace falta su distancia acumulada a lo largo del tiempo en movimiento.
 */
export interface GhostTrack {
  /** Tiempo en movimiento (s), creciente. */
  t: number[];
  /** Distancia acumulada (m), no decreciente. */
  d: number[];
}

export function ghostTrack(samples: readonly { elapsedS: number; distanceM: number }[]): GhostTrack {
  const t: number[] = [];
  const d: number[] = [];
  for (const s of samples) {
    if (t.length && s.elapsedS <= t[t.length - 1]!) continue;
    t.push(s.elapsedS);
    d.push(Math.max(s.distanceM, d[d.length - 1] ?? 0));
  }
  return { t, d };
}

/** Búsqueda binaria + interpolación lineal de `ys` en `x` sobre `xs` creciente. */
function interp(xs: number[], ys: number[], x: number): number {
  const n = xs.length;
  if (n === 0) return 0;
  if (x <= xs[0]!) return ys[0]!;
  if (x >= xs[n - 1]!) return ys[n - 1]!;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid]! <= x) lo = mid;
    else hi = mid;
  }
  const span = xs[hi]! - xs[lo]!;
  return span > 0 ? ys[lo]! + ((ys[hi]! - ys[lo]!) * (x - xs[lo]!)) / span : ys[lo]!;
}

/** Distancia del fantasma a los `elapsedS` segundos. */
export function ghostDistanceAt(g: GhostTrack, elapsedS: number): number {
  return interp(g.t, g.d, elapsedS);
}

/** Segundos que tardó el fantasma en llegar a `distanceM` (null si no llegó). */
export function ghostTimeAt(g: GhostTrack, distanceM: number): number | null {
  const last = g.d[g.d.length - 1];
  if (last == null || distanceM > last) return null;
  // `d` puede tener tramos planos (paradas): se busca el primer instante.
  return interp(g.d, g.t, distanceM);
}

export interface GhostGap {
  /** Metros que te saca el fantasma (negativo: vas por delante). */
  aheadM: number;
  /** Segundos de diferencia (positivo: vas más lento). null si el fantasma no llegó tan lejos. */
  timeS: number | null;
}

export function ghostGap(g: GhostTrack, elapsedS: number, distanceM: number): GhostGap {
  const gt = ghostTimeAt(g, distanceM);
  return { aheadM: ghostDistanceAt(g, elapsedS) - distanceM, timeS: gt == null ? null : elapsedS - gt };
}

/** De las actividades en una ruta, la más rápida que la completó. */
export function pickGhost<T extends { elapsedS: number; distanceM: number }>(candidates: readonly T[], routeLengthM: number): T | null {
  let best: T | null = null;
  for (const c of candidates) {
    if (c.distanceM < routeLengthM * 0.98) continue;
    if (!best || c.elapsedS < best.elapsedS) best = c;
  }
  return best;
}
