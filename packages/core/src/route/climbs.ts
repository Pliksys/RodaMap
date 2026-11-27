import { routeStateAt } from './process';
import type { ProcessedRoute } from './types';

/** Una subida detectada en la ruta. */
export interface Climb {
  startM: number;
  endM: number;
  lengthM: number;
  gainM: number;
  /** Pendiente media (fracción). */
  avgGrade: number;
  /** Pendiente máxima (fracción, del perfil suavizado). */
  maxGrade: number;
  /** Categoría al estilo de las carreras: '4', '3', '2', '1' o 'HC' (null si no llega). */
  category: '4' | '3' | '2' | '1' | 'HC' | null;
}

export interface ClimbOptions {
  minLengthM?: number;
  minGainM?: number;
  minAvgGrade?: number;
}

const DEFAULTS: Required<ClimbOptions> = { minLengthM: 500, minGainM: 25, minAvgGrade: 0.03 };

/** Categoría por longitud × pendiente media (%), como hacen Strava y otros. */
export function climbCategory(lengthM: number, avgGrade: number): Climb['category'] {
  const score = lengthM * avgGrade * 100;
  if (score >= 80_000) return 'HC';
  if (score >= 64_000) return '1';
  if (score >= 32_000) return '2';
  if (score >= 16_000) return '3';
  if (score >= 8_000) return '4';
  return null;
}

/**
 * Detecta las subidas: tramos desde un mínimo hasta una cima en los que no se
 * baja más de 10 m (o del 25 % de lo subido). Así un pequeño descanso dentro
 * de un puerto no lo parte en dos.
 */
export function detectClimbs(route: ProcessedRoute, options: ClimbOptions = {}): Climb[] {
  const o = { ...DEFAULTS, ...options };
  const { ele, dist, grade } = route;
  const out: Climb[] = [];
  if (!route.hasElevation || ele.length < 2) return out;

  const close = (a: number, b: number) => {
    const lengthM = dist[b]! - dist[a]!;
    const gainM = ele[b]! - ele[a]!;
    if (lengthM < o.minLengthM || gainM < o.minGainM) return;
    const avgGrade = gainM / lengthM;
    if (avgGrade < o.minAvgGrade) return;
    let maxGrade = 0;
    for (let i = a; i <= b; i++) maxGrade = Math.max(maxGrade, grade[i]!);
    out.push({ startM: dist[a]!, endM: dist[b]!, lengthM, gainM, avgGrade, maxGrade, category: climbCategory(lengthM, avgGrade) });
  };

  let low = 0;
  let peak = 0;
  for (let i = 1; i < ele.length; i++) {
    if (ele[i]! > ele[peak]!) peak = i;
    const gain = ele[peak]! - ele[low]!;
    const drop = ele[peak]! - ele[i]!;
    if (drop > Math.max(10, 0.25 * gain)) {
      if (peak > low) close(low, peak);
      low = i;
      peak = i;
    } else if (ele[i]! <= ele[low]!) {
      // Todavía en el llano o bajando: el inicio se mueve al punto más bajo.
      low = i;
      peak = i;
    }
  }
  if (peak > low) close(low, peak);
  return out;
}

/** Situación respecto a la próxima subida. */
export type ClimbStatus =
  | { kind: 'ahead'; climb: Climb; inM: number }
  | { kind: 'on'; climb: Climb; remainingM: number; remainingGainM: number; progress: number; gradeNow: number };

/**
 * Subida en curso o la próxima a menos de `lookaheadM`. `positionM` es la
 * posición sobre la ruta (en circuito, dentro de la vuelta).
 */
export function climbStatus(route: ProcessedRoute, climbs: readonly Climb[], positionM: number, lookaheadM = 1000): ClimbStatus | null {
  for (const c of climbs) {
    if (positionM >= c.startM && positionM < c.endM) {
      const st = routeStateAt(route, positionM);
      const topEle = routeStateAt(route, c.endM).eleM;
      return {
        kind: 'on',
        climb: c,
        remainingM: c.endM - positionM,
        remainingGainM: Math.max(0, topEle - st.eleM),
        progress: (positionM - c.startM) / c.lengthM,
        gradeNow: st.grade,
      };
    }
    if (c.startM > positionM) {
      return c.startM - positionM <= lookaheadM ? { kind: 'ahead', climb: c, inM: c.startM - positionM } : null;
    }
  }
  return null;
}
