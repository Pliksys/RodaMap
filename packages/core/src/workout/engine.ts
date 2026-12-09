import { stepTargetW, totalDurationS, type Workout, type WorkoutStep } from './model';

export interface WorkoutState {
  finished: boolean;
  stepIndex: number;
  step: WorkoutStep | null;
  /** Vatios objetivo (null en pasos libres o al terminar). */
  targetW: number | null;
  /** Vatios objetivo del siguiente paso (para avisar). */
  nextTargetW: number | null;
  elapsedS: number;
  stepElapsedS: number;
  stepRemainingS: number;
  totalRemainingS: number;
  /** Multiplicador de intensidad (1 = 100 %). */
  intensity: number;
  /** Mensaje de texto activo (eventos de .zwo). */
  message: string | null;
}

const MESSAGE_SHOW_S = 10;

/** Estado guardable del reproductor (para continuar tras un cierre de la app). */
export interface WorkoutEngineState {
  elapsed: number;
  skipped: number;
  intensity: number;
}

/**
 * Reproductor de un entreno: avanza con `tick(dt)` sólo cuando se le pide
 * (la sesión no lo avanza en pausa), permite saltar pasos y ajustar la
 * intensidad.
 */
export class WorkoutEngine {
  private elapsed = 0;
  /** Desplazamiento acumulado por saltos de paso (s). */
  private skipped = 0;
  private intensity = 1;
  private readonly starts: number[];
  private readonly total: number;

  constructor(
    readonly workout: Workout,
    private ftpW: number,
  ) {
    let acc = 0;
    this.starts = workout.steps.map((s) => {
      const st = acc;
      acc += s.durationS;
      return st;
    });
    this.total = totalDurationS(workout);
  }

  exportState(): WorkoutEngineState {
    return { elapsed: this.elapsed, skipped: this.skipped, intensity: this.intensity };
  }

  restore(s: WorkoutEngineState): void {
    this.elapsed = Math.max(0, s.elapsed);
    this.skipped = Math.max(0, s.skipped);
    this.intensity = Math.min(1.5, Math.max(0.5, s.intensity));
  }

  setFtp(ftpW: number): void {
    this.ftpW = ftpW;
  }

  /** Ajusta la intensidad (p. ej. +0.05 = +5 %), entre 50 % y 150 %. */
  adjustIntensity(delta: number): void {
    this.intensity = Math.min(1.5, Math.max(0.5, Math.round((this.intensity + delta) * 100) / 100));
  }

  tick(dtS: number): WorkoutState {
    if (dtS > 0) this.elapsed += dtS;
    return this.state();
  }

  /** Salta al inicio del siguiente paso. */
  skipStep(): void {
    const pos = this.position();
    const i = this.indexAt(pos);
    if (i < 0) return;
    const nextStart = this.starts[i]! + this.workout.steps[i]!.durationS;
    this.skipped += nextStart - pos;
  }

  private position(): number {
    return Math.min(this.total, this.elapsed + this.skipped);
  }

  private indexAt(pos: number): number {
    if (pos >= this.total) return -1;
    let lo = 0;
    let hi = this.starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.starts[mid]! <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  state(): WorkoutState {
    const pos = this.position();
    const i = this.indexAt(pos);
    if (i < 0) {
      return {
        finished: true,
        stepIndex: this.workout.steps.length,
        step: null,
        targetW: null,
        nextTargetW: null,
        elapsedS: this.elapsed,
        stepElapsedS: 0,
        stepRemainingS: 0,
        totalRemainingS: 0,
        intensity: this.intensity,
        message: null,
      };
    }
    const step = this.workout.steps[i]!;
    const inStep = pos - this.starts[i]!;
    const next = this.workout.steps[i + 1];
    const msg = step.texts?.find((t) => inStep >= t.offsetS && inStep < t.offsetS + MESSAGE_SHOW_S)?.message ?? null;
    return {
      finished: false,
      stepIndex: i,
      step,
      targetW: stepTargetW(step, inStep, this.ftpW, this.intensity),
      nextTargetW: next ? stepTargetW(next, 0, this.ftpW, this.intensity) : null,
      elapsedS: this.elapsed,
      stepElapsedS: inStep,
      stepRemainingS: step.durationS - inStep,
      totalRemainingS: this.total - pos,
      intensity: this.intensity,
      message: msg,
    };
  }
}
