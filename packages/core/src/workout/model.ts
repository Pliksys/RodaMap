/**
 * Modelo único de entreno estructurado. Todos los formatos (.zwo, .erg,
 * .mrc, .fit) se convierten a una lista plana de pasos (repeticiones ya
 * expandidas).
 */

export type WorkoutTarget =
  /** Fracción del FTP (0.95 = 95 %); `end` distinto de `start` es una rampa. */
  | { kind: 'ftp'; start: number; end: number }
  /** Vatios absolutos. */
  | { kind: 'watts'; start: number; end: number }
  /** Libre: sin objetivo (el rodillo pasa a modo pendiente). */
  | { kind: 'free' };

export type StepIntensity = 'warmup' | 'active' | 'rest' | 'cooldown' | 'free';

export interface TextEvent {
  /** Segundos desde el inicio del paso. */
  offsetS: number;
  message: string;
}

export interface WorkoutStep {
  durationS: number;
  target: WorkoutTarget;
  intensity: StepIntensity;
  label?: string;
  cadenceRpm?: number;
  /** Índice de repetición (1..n) y total, si el paso viene de un bloque repetido. */
  repeat?: { index: number; of: number };
  texts?: TextEvent[];
}

export type WorkoutFormat = 'zwo' | 'erg' | 'mrc' | 'fit' | 'mapride';

export interface Workout {
  name: string;
  description?: string;
  author?: string;
  format: WorkoutFormat;
  steps: WorkoutStep[];
}

export const totalDurationS = (w: Workout): number => w.steps.reduce((s, st) => s + st.durationS, 0);

/** Vatios objetivo de un paso a `t` segundos de su inicio (null si es libre). */
export function stepTargetW(step: WorkoutStep, tInStepS: number, ftpW: number, intensity = 1): number | null {
  const tg = step.target;
  if (tg.kind === 'free') return null;
  const frac = step.durationS > 0 ? Math.min(1, Math.max(0, tInStepS / step.durationS)) : 0;
  const v = tg.start + (tg.end - tg.start) * frac;
  return Math.round((tg.kind === 'ftp' ? v * ftpW : v) * intensity);
}

/** Intensidad media del paso en fracción de FTP (para colores y TSS). */
export function stepFtpFraction(step: WorkoutStep, ftpW: number): number | null {
  const tg = step.target;
  if (tg.kind === 'free') return null;
  const mid = (tg.start + tg.end) / 2;
  return tg.kind === 'ftp' ? mid : mid / ftpW;
}

/** Zona de potencia (Coggan, 1–7) para una fracción de FTP. */
export function powerZone(ftpFraction: number): number {
  if (ftpFraction < 0.56) return 1;
  if (ftpFraction < 0.76) return 2;
  if (ftpFraction < 0.91) return 3;
  if (ftpFraction < 1.06) return 4;
  if (ftpFraction < 1.21) return 5;
  if (ftpFraction < 1.51) return 6;
  return 7;
}

export interface WorkoutMetrics {
  durationS: number;
  /** Potencia normalizada estimada (fracción de FTP). */
  intensityFactor: number;
  tss: number;
  /** Potencia media estimada (fracción de FTP), con los pasos libres al 50 %. */
  averageFraction: number;
}

/**
 * Métricas estimadas suponiendo que se cumple el objetivo. NP ≈ (media de
 * p⁴)^¼ segundo a segundo (sin la media móvil de 30 s, que en bloques
 * constantes apenas cambia el resultado). Los pasos libres cuentan al 50 %.
 */
export function workoutMetrics(w: Workout, ftpW: number): WorkoutMetrics {
  let total = 0;
  let sum = 0;
  let sum4 = 0;
  for (const st of w.steps) {
    const n = Math.max(0, Math.round(st.durationS));
    for (let t = 0; t < n; t++) {
      const watts = stepTargetW(st, t + 0.5, ftpW);
      const f = watts == null ? 0.5 : watts / ftpW;
      sum += f;
      sum4 += f ** 4;
    }
    total += n;
  }
  if (total === 0 || ftpW <= 0) return { durationS: 0, intensityFactor: 0, tss: 0, averageFraction: 0 };
  const ifactor = (sum4 / total) ** 0.25;
  return {
    durationS: total,
    intensityFactor: ifactor,
    tss: (total / 3600) * ifactor * ifactor * 100,
    averageFraction: sum / total,
  };
}
