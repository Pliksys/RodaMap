import type { RideStatus } from './ride-engine';

export interface AutoPauseOptions {
  /** Segundos sin potencia para pausar (0 = desactivado). */
  noPowerS: number;
  /** Potencia mínima que cuenta como "pedalear" (W). */
  minPowerW: number;
  /** Velocidad por debajo de la cual se considera parado (m/s). */
  stoppedSpeedMs: number;
  /** Arrancar la sesión al empezar a pedalear. */
  autoStart: boolean;
}

export const DEFAULT_AUTO_PAUSE: AutoPauseOptions = {
  noPowerS: 10,
  minPowerW: 20,
  stoppedSpeedMs: 0.3,
  autoStart: true,
};

export type AutoAction = 'start' | 'pause' | 'resume' | null;

export interface AutoInputs {
  status: RideStatus;
  powerW: number | null;
  cadenceRpm: number | null;
  speedMs: number;
}

/**
 * Arranque, pausa y reanudación automáticos:
 * - en espera, empieza al pedalear (si `autoStart`);
 * - rodando, pausa si la velocidad virtual llega a 0 sin pedalear o tras
 *   `noPowerS` segundos sin potencia (en bajada se puede rodar sin pedalear);
 * - en pausa, se reanuda al volver a pedalear.
 */
export class AutoPauseController {
  private noPowerFor = 0;

  constructor(private opts: AutoPauseOptions = DEFAULT_AUTO_PAUSE) {}

  setOptions(opts: AutoPauseOptions): void {
    this.opts = opts;
  }

  private pedaling(i: AutoInputs): boolean {
    return (i.powerW ?? 0) >= this.opts.minPowerW || (i.cadenceRpm ?? 0) > 0;
  }

  update(i: AutoInputs, dtS: number): AutoAction {
    const pedaling = this.pedaling(i);
    if (i.status === 'ready') {
      this.noPowerFor = 0;
      return this.opts.autoStart && pedaling ? 'start' : null;
    }
    if (i.status === 'paused') {
      this.noPowerFor = 0;
      return pedaling ? 'resume' : null;
    }
    if (i.status !== 'riding' || this.opts.noPowerS <= 0) return null;
    if (pedaling) {
      this.noPowerFor = 0;
      return null;
    }
    this.noPowerFor += dtS;
    if (i.speedMs < this.opts.stoppedSpeedMs || this.noPowerFor >= this.opts.noPowerS) {
      this.noPowerFor = 0;
      return 'pause';
    }
    return null;
  }
}
