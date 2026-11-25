import { mulberry32, noise } from '../util/random';
import type { HeartRateReading } from './types';

export interface SimulatedHeartRateOptions {
  restBpm?: number;
  maxBpm?: number;
  /** FTP del ciclista: la FC de equilibrio escala con potencia/FTP. */
  ftpW?: number;
  seed?: number;
}

/**
 * Pulso simulado: modelo de primer orden hacia una FC de equilibrio que
 * depende de la potencia (sube más rápido de lo que baja).
 */
export class SimulatedHeartRate {
  private bpm: number;
  private readonly rest: number;
  private readonly max: number;
  private readonly ftp: number;
  private readonly rand: () => number;

  constructor(opts: SimulatedHeartRateOptions = {}) {
    this.rest = opts.restBpm ?? 60;
    this.max = opts.maxBpm ?? 185;
    this.ftp = opts.ftpW ?? 250;
    this.bpm = this.rest;
    this.rand = mulberry32(opts.seed ?? 7);
  }

  /** FC de equilibrio para una potencia sostenida. */
  steadyStateBpm(powerW: number): number {
    const intensity = Math.min(1.3, Math.max(0, powerW) / this.ftp);
    // ~90 % de la reserva cardiaca al ritmo de FTP.
    return this.rest + (this.max - this.rest) * Math.min(1, 0.25 + 0.65 * intensity);
  }

  update(dtS: number, powerW: number): HeartRateReading {
    const target = powerW > 0 ? this.steadyStateBpm(powerW) : this.rest;
    const tau = target > this.bpm ? 25 : 40;
    this.bpm += (target - this.bpm) * (1 - Math.exp(-dtS / tau));
    return { bpm: Math.round(this.bpm + noise(this.rand, 0.8)) };
  }
}
