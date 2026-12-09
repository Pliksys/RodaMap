import type { TrainerControl, TrainerMode } from '../devices/types';

export interface ResistanceSettings {
  /** Dificultad del modo simulación (0–1): fracción de la pendiente real que se envía. */
  difficulty: number;
  /** Si es false, las bajadas se envían como llano. */
  applyDescents: boolean;
  /** Crr enviado al rodillo. */
  crr: number;
  /** Cw = ½·ρ·CdA (kg/m) enviado al rodillo. */
  cwKgPerM: number;
}

export const DEFAULT_RESISTANCE: ResistanceSettings = {
  difficulty: 0.5,
  applyDescents: true,
  crr: 0.004,
  cwKgPerM: 0.51,
};

export interface ResistanceControllerOptions {
  /** Intervalo mínimo entre órdenes (ms). Los rodillos no toleran bien el spam. */
  minIntervalMs?: number;
  /** Cambio mínimo de pendiente para reenviar (fracción: 0.001 = 0,1 %). */
  gradeEpsilon?: number;
  /** Reenvío periódico aunque no cambie nada (ms), por si el rodillo se reinicia. */
  keepAliveMs?: number;
}

/** Pendiente efectiva que se envía al rodillo. */
export function effectiveGrade(rawGrade: number, s: ResistanceSettings): number {
  const g = rawGrade < 0 && !s.applyDescents ? 0 : rawGrade;
  return g * Math.min(1, Math.max(0, s.difficulty));
}

/**
 * Decide qué y cuándo mandar al rodillo: limita la frecuencia, evita
 * reenviar valores iguales, no solapa órdenes (si hay una en vuelo guarda
 * sólo la última) y repite periódicamente el estado deseado.
 */
export class ResistanceController {
  private desired: TrainerMode | null = null;
  private lastSent: TrainerMode | null = null;
  private lastSentAt = -Infinity;
  private inFlight = false;
  private readonly minInterval: number;
  private readonly eps: number;
  private readonly keepAlive: number;
  private lastError: string | null = null;
  private rejected = 0;

  constructor(
    private readonly trainer: TrainerControl,
    private settings: ResistanceSettings = DEFAULT_RESISTANCE,
    opts: ResistanceControllerOptions = {},
  ) {
    this.minInterval = opts.minIntervalMs ?? 1000;
    this.eps = opts.gradeEpsilon ?? 0.001;
    this.keepAlive = opts.keepAliveMs ?? 10_000;
  }

  setSettings(s: ResistanceSettings): void {
    this.settings = s;
  }

  /**
   * Lo último que el rodillo ha aceptado (para el registro de la actividad):
   * modo, pendiente o vatios, y cuántas órdenes ha rechazado en total.
   */
  applied(): { mode: TrainerMode | null; rejected: number } {
    return { mode: this.lastSent, rejected: this.rejected };
  }

  /** Último error del rodillo (para mostrarlo en la UI). */
  error(): string | null {
    return this.lastError;
  }

  /** Modo simulación con la pendiente real del tramo. */
  simulate(rawGrade: number, nowMs: number): void {
    if (!this.trainer.capabilities.simulation) return;
    this.desired = {
      kind: 'simulation',
      grade: effectiveGrade(rawGrade, this.settings),
      crr: this.settings.crr,
      cwKgPerM: this.settings.cwKgPerM,
    };
    this.pump(nowMs);
  }

  /** Modo ERG con potencia objetivo. */
  erg(targetPowerW: number, nowMs: number): void {
    if (!this.trainer.capabilities.erg) return;
    this.desired = { kind: 'erg', targetPowerW: Math.round(targetPowerW) };
    this.pump(nowMs);
  }

  /** Deja el rodillo en llano (al terminar o salir). */
  async release(): Promise<void> {
    this.desired = null;
    if (!this.trainer.capabilities.simulation) return;
    try {
      await this.trainer.setMode({ kind: 'simulation', grade: 0, crr: this.settings.crr, cwKgPerM: this.settings.cwKgPerM });
    } catch {
      // Si el rodillo ya no está, no importa.
    }
  }

  private differs(a: TrainerMode | null, b: TrainerMode | null): boolean {
    if (!a || !b || a.kind !== b.kind) return true;
    if (a.kind === 'erg' && b.kind === 'erg') return a.targetPowerW !== b.targetPowerW;
    if (a.kind === 'simulation' && b.kind === 'simulation') return Math.abs(a.grade - b.grade) >= this.eps;
    return false;
  }

  private pump(nowMs: number): void {
    const want = this.desired;
    if (!want || this.inFlight) return;
    const changed = this.differs(want, this.lastSent);
    const due = nowMs - this.lastSentAt >= (changed ? this.minInterval : this.keepAlive);
    if (!due) return;
    this.inFlight = true;
    this.lastSentAt = nowMs;
    this.trainer
      .setMode(want)
      .then(() => {
        this.lastSent = want;
        this.lastError = null;
      })
      .catch((e: unknown) => {
        this.rejected += 1;
        this.lastError = e instanceof Error ? e.message : String(e);
      })
      .finally(() => {
        this.inFlight = false;
      });
  }
}
