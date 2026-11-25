/** Cycling Power Service (0x1818): medida de potencia y cálculo de cadencia. */
import { ByteReader } from './bytes';

export interface CyclingPowerMeasurement {
  powerW: number;
  /** Revoluciones de biela acumuladas (u16, da la vuelta). */
  crankRevolutions?: number;
  /** Instante del último evento de biela, en 1/1024 s (u16, da la vuelta). */
  crankEventTime?: number;
}

/** Cycling Power Measurement (0x2A63). */
export function parseCyclingPowerMeasurement(bytes: ArrayLike<number>): CyclingPowerMeasurement {
  const r = new ByteReader(bytes);
  const flags = r.u16();
  const has = (bit: number) => (flags & (1 << bit)) !== 0;
  const out: CyclingPowerMeasurement = { powerW: r.s16() };
  if (has(0)) r.skip(1); // balance de pedaleo
  if (has(2)) r.skip(2); // par acumulado
  if (has(4)) r.skip(6); // revoluciones de rueda (u32) + tiempo (u16)
  if (has(5)) {
    out.crankRevolutions = r.u16();
    out.crankEventTime = r.u16();
  }
  return out;
}

/**
 * Cadencia a partir de revoluciones y tiempos de evento de biela acumulados
 * (CPS y CSC). Gestiona el desbordamiento de los contadores de 16 bits y
 * devuelve 0 si no hay eventos nuevos durante `stopAfterMs`.
 */
export class CrankCadenceCalculator {
  private lastRevs: number | null = null;
  private lastTime: number | null = null;
  private lastChangeMs = 0;
  private cadence = 0;

  constructor(private readonly stopAfterMs = 3000) {}

  update(revs: number, eventTime1024: number, nowMs: number): number {
    if (this.lastRevs !== null && this.lastTime !== null) {
      const dRevs = (revs - this.lastRevs + 0x10000) % 0x10000;
      const dTime = (eventTime1024 - this.lastTime + 0x10000) % 0x10000;
      if (dRevs > 0 && dTime > 0) {
        const rpm = (dRevs * 60 * 1024) / dTime;
        if (rpm < 250) this.cadence = rpm; // descarta lecturas imposibles
        this.lastChangeMs = nowMs;
      } else if (nowMs - this.lastChangeMs > this.stopAfterMs) {
        this.cadence = 0;
      }
    } else {
      this.lastChangeMs = nowMs;
    }
    this.lastRevs = revs;
    this.lastTime = eventTime1024;
    return this.cadence;
  }
}
