import { airDensityAt, stepSpeed, type BikePhysicsParams } from '../physics/bike-model';
import { routeStateAt } from '../route/process';
import type { ProcessedRoute, RouteState } from '../route/types';
import type { SensorReadings } from '../devices/types';

export type RideStatus = 'ready' | 'riding' | 'paused' | 'finished';

export interface RideEngineConfig {
  route: ProcessedRoute;
  physics: BikePhysicsParams;
  /** Calcular la densidad del aire según la altitud del tramo. */
  airDensityFromAltitude?: boolean;
  /** Temperatura para el cálculo de la densidad (°C). */
  temperatureC?: number;
  /** Intervalo de grabación (s). */
  recordIntervalS?: number;
  /** Distancia inicial (m), por si se empieza a mitad de ruta. */
  startDistanceM?: number;
}

/** Muestra grabada (1 Hz por defecto); base del futuro .fit. */
export interface RideSample {
  /** Tiempo en movimiento desde el inicio (s). */
  elapsedS: number;
  /** Hora real (epoch ms). */
  timestampMs: number;
  lat: number;
  lon: number;
  eleM: number;
  distanceM: number;
  speedMs: number;
  powerW: number | null;
  cadenceRpm: number | null;
  heartRateBpm: number | null;
  grade: number;
}

export interface RideSnapshot {
  status: RideStatus;
  elapsedS: number;
  distanceM: number;
  remainingM: number;
  /** 0–1 */
  progress: number;
  speedMs: number;
  powerW: number | null;
  cadenceRpm: number | null;
  heartRateBpm: number | null;
  ascentM: number;
  route: RouteState;
  avgPowerW: number;
  maxPowerW: number;
  avgSpeedMs: number;
  avgHeartRateBpm: number | null;
}

export interface RideSummary {
  elapsedS: number;
  distanceM: number;
  ascentM: number;
  avgPowerW: number;
  maxPowerW: number;
  avgSpeedMs: number;
  avgHeartRateBpm: number | null;
  maxHeartRateBpm: number | null;
  avgCadenceRpm: number | null;
}

/**
 * Motor de una sesión de rodaje. Es puro y se avanza con `tick(dt, sensores)`
 * desde un bucle externo (10 Hz en la app). No sabe nada de BLE ni de UI.
 */
export class RideEngine {
  private readonly cfg: Required<Omit<RideEngineConfig, 'startDistanceM'>>;
  private status: RideStatus = 'ready';
  private elapsedS = 0;
  private distanceM: number;
  private readonly startDistanceM: number;
  private speedMs = 0;
  private ascentM = 0;
  private routeState: RouteState;
  private lastReadings: SensorReadings = { powerW: null, cadenceRpm: null, heartRateBpm: null };
  private readonly samples: RideSample[] = [];
  private nextSampleAtS = 0;

  // Acumuladores para medias.
  private energyJ = 0;
  private maxPowerW = 0;
  private hrSum = 0;
  private hrTime = 0;
  private maxHr = 0;
  private cadSum = 0;
  private cadTime = 0;

  constructor(config: RideEngineConfig) {
    this.cfg = {
      airDensityFromAltitude: true,
      temperatureC: 15,
      recordIntervalS: 1,
      ...config,
    };
    this.startDistanceM = Math.min(Math.max(0, config.startDistanceM ?? 0), config.route.totalDistanceM);
    this.distanceM = this.startDistanceM;
    this.routeState = routeStateAt(config.route, this.distanceM);
  }

  get route(): ProcessedRoute {
    return this.cfg.route;
  }

  getStatus(): RideStatus {
    return this.status;
  }

  /** Pendiente actual: la que se envía al rodillo en modo simulación. */
  currentGrade(): number {
    return this.routeState.grade;
  }

  start(): void {
    if (this.status === 'ready' || this.status === 'paused') this.status = 'riding';
  }

  pause(): void {
    if (this.status === 'riding') {
      this.status = 'paused';
      this.speedMs = 0;
    }
  }

  finish(): void {
    if (this.status !== 'finished') {
      this.status = 'finished';
      this.speedMs = 0;
    }
  }

  /**
   * Avanza la simulación `dtS` segundos con las últimas lecturas.
   * `nowMs` es la hora real (para las marcas de tiempo del .fit).
   */
  tick(dtS: number, readings: SensorReadings, nowMs: number = Date.now()): RideSnapshot {
    this.lastReadings = readings;
    if (this.status !== 'riding' || dtS <= 0) return this.snapshot();

    const power = readings.powerW ?? 0;
    const grade = this.routeState.grade;
    const params: BikePhysicsParams = this.cfg.airDensityFromAltitude
      ? { ...this.cfg.physics, airDensity: airDensityAt(this.routeState.eleM, this.cfg.temperatureC) }
      : this.cfg.physics;

    const v0 = this.speedMs;
    const v1 = stepSpeed(v0, power, grade, dtS, params);
    this.speedMs = v1;
    this.elapsedS += dtS;

    const prevEle = this.routeState.eleM;
    const total = this.cfg.route.totalDistanceM;
    this.distanceM = Math.min(total, this.distanceM + ((v0 + v1) / 2) * dtS);
    this.routeState = routeStateAt(this.cfg.route, this.distanceM);
    const dEle = this.routeState.eleM - prevEle;
    if (dEle > 0) this.ascentM += dEle;

    // Medias ponderadas por tiempo.
    this.energyJ += power * dtS;
    this.maxPowerW = Math.max(this.maxPowerW, power);
    if (readings.heartRateBpm != null) {
      this.hrSum += readings.heartRateBpm * dtS;
      this.hrTime += dtS;
      this.maxHr = Math.max(this.maxHr, readings.heartRateBpm);
    }
    if (readings.cadenceRpm != null) {
      this.cadSum += readings.cadenceRpm * dtS;
      this.cadTime += dtS;
    }

    while (this.elapsedS + 1e-9 >= this.nextSampleAtS) {
      this.record(nowMs);
      this.nextSampleAtS += this.cfg.recordIntervalS;
    }

    if (this.distanceM >= total) this.finish();
    return this.snapshot();
  }

  private record(nowMs: number): void {
    const r = this.lastReadings;
    this.samples.push({
      elapsedS: Math.round(this.elapsedS * 1000) / 1000,
      timestampMs: nowMs,
      lat: this.routeState.lat,
      lon: this.routeState.lon,
      eleM: this.routeState.eleM,
      distanceM: this.distanceM,
      speedMs: this.speedMs,
      powerW: r.powerW,
      cadenceRpm: r.cadenceRpm,
      heartRateBpm: r.heartRateBpm,
      grade: this.routeState.grade,
    });
  }

  getSamples(): readonly RideSample[] {
    return this.samples;
  }

  summary(): RideSummary {
    return {
      elapsedS: this.elapsedS,
      distanceM: this.distanceM - this.startDistanceM,
      ascentM: this.ascentM,
      avgPowerW: this.elapsedS > 0 ? this.energyJ / this.elapsedS : 0,
      maxPowerW: this.maxPowerW,
      avgSpeedMs: this.elapsedS > 0 ? (this.distanceM - this.startDistanceM) / this.elapsedS : 0,
      avgHeartRateBpm: this.hrTime > 0 ? this.hrSum / this.hrTime : null,
      maxHeartRateBpm: this.hrTime > 0 ? this.maxHr : null,
      avgCadenceRpm: this.cadTime > 0 ? this.cadSum / this.cadTime : null,
    };
  }

  snapshot(): RideSnapshot {
    const total = this.cfg.route.totalDistanceM;
    const s = this.summary();
    return {
      status: this.status,
      elapsedS: this.elapsedS,
      distanceM: this.distanceM,
      remainingM: Math.max(0, total - this.distanceM),
      progress: total > 0 ? this.distanceM / total : 0,
      speedMs: this.speedMs,
      powerW: this.lastReadings.powerW,
      cadenceRpm: this.lastReadings.cadenceRpm,
      heartRateBpm: this.lastReadings.heartRateBpm,
      ascentM: this.ascentM,
      route: this.routeState,
      avgPowerW: s.avgPowerW,
      maxPowerW: s.maxPowerW,
      avgSpeedMs: s.avgSpeedMs,
      avgHeartRateBpm: s.avgHeartRateBpm,
    };
  }
}
