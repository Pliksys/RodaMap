/** Cámara que se adapta a la pendiente y a la velocidad. */
export interface DynamicCameraInput {
  baseZoom: number;
  basePitch: number;
  /** Pendiente (fracción). */
  grade: number;
  speedMs: number;
}

/** Inclinación máxima a la que llega la cámara dinámica en las subidas. */
export const MAX_CLIMB_PITCH = 78;

/**
 * Objetivo de zoom e inclinación: en las subidas se acerca e inclina más (se
 * ve la rampa delante); a alta velocidad se aleja para ver más carretera.
 */
export function dynamicCameraTarget({ baseZoom, basePitch, grade, speedMs }: DynamicCameraInput): { zoom: number; pitch: number } {
  const climb = Math.min(1, Math.max(0, (grade - 0.02) / 0.08)); // 2 % → 0, 10 % → 1
  const fast = Math.min(1, Math.max(0, (speedMs * 3.6 - 25) / 25)); // 25 km/h → 0, 50 km/h → 1
  return {
    zoom: baseZoom + 0.6 * climb - 0.9 * fast,
    // Nunca menos que la inclinación elegida; en subidas, hasta 78° como mucho.
    pitch: Math.max(basePitch, Math.min(MAX_CLIMB_PITCH, basePitch + 12 * climb)),
  };
}

/** Suavizado exponencial hacia `target` con constante de tiempo `tauS`. */
export function approach(current: number, target: number, dtS: number, tauS: number): number {
  if (tauS <= 0) return target;
  return current + (target - current) * (1 - Math.exp(-dtS / tauS));
}
