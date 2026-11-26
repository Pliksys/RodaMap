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
  /**
   * Circuito: al llegar al final se vuelve al inicio y se cuenta una vuelta
   * (la sesión no termina sola). Sin `loop`, la sesión termina en meta.
   */
  loop?: boolean;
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
  /** Distancia acumulada recorrida (m). */
  distanceM: number;
  speedMs: number;
  powerW: number | null;
  cadenceRpm: number | null;
  heartRateBpm: number | null;
  grade: number;
  /** Vuelta (1, 2, …). */
  lap: number;
}

export interface RideSnapshot {
  status: RideStatus;
  elapsedS: number;
  /** Distancia acumulada recorrida en la sesión (m). */
  distanceM: number;
  /** Posición sobre la ruta (m). */
  positionM: number;
  /** Vuelta actual (1, 2, …). */
  lap: number;
  /** Distancia hasta el final de la ruta (o de la vuelta, en circuito). */
  remainingM: number;
  /** Avance en la ruta o en la vuelta actual (0–1). */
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
  /** Posición sobre la ruta. */
  private positionM: number;
  /** Distancia acumulada recorrida. */
  private riddenM = 0;
  private lap = 1;
  /** Tiempo en movimiento al inicio de cada vuelta. */
  private readonly lapStartsS: number[] = [0];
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
      loop: false,
      ...config,
    };
    this.positionM = Math.min(Math.max(0, config.startDistanceM ?? 0), config.route.totalDistanceM);
    this.routeState = routeStateAt(config.route, this.positionM);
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
    const step = ((v0 + v1) / 2) * dtS;
    let next = this.positionM + step;
    let wrapped = false;
    if (next >= total) {
      if (this.cfg.loop && total > 0) {
        next -= total;
        wrapped = true;
        this.lap += 1;
        this.lapStartsS.push(this.elapsedS);
      } else {
        next = total;
      }
    }
    this.riddenM += next - this.positionM + (wrapped ? total : 0);
    this.positionM = next;
    this.routeState = routeStateAt(this.cfg.route, this.positionM);
    // Al saltar del final al inicio no se cuenta el cambio de altura.
    const dEle = wrapped ? 0 : this.routeState.eleM - prevEle;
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

    if (!this.cfg.loop && this.positionM >= total) this.finish();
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
      distanceM: this.riddenM,
      speedMs: this.speedMs,
      powerW: r.powerW,
      cadenceRpm: r.cadenceRpm,
      heartRateBpm: r.heartRateBpm,
      grade: this.routeState.grade,
      lap: this.lap,
    });
  }

  getSamples(): readonly RideSample[] {
    return this.samples;
  }

  /** Activa o desactiva el circuito (repetir la ruta al llegar al final). */
  setLoop(loop: boolean): void {
    this.cfg.loop = loop;
  }

  isLoop(): boolean {
    return this.cfg.loop;
  }

  /** Tiempo en movimiento al inicio de cada vuelta (para los laps del .fit). */
  getLapStarts(): readonly number[] {
    return this.lapStartsS;
  }

  summary(): RideSummary {
    return {
      elapsedS: this.elapsedS,
      distanceM: this.riddenM,
      ascentM: this.ascentM,
      avgPowerW: this.elapsedS > 0 ? this.energyJ / this.elapsedS : 0,
      maxPowerW: this.maxPowerW,
      avgSpeedMs: this.elapsedS > 0 ? this.riddenM / this.elapsedS : 0,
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
      distanceM: this.riddenM,
      positionM: this.positionM,
      lap: this.lap,
      remainingM: Math.max(0, total - this.positionM),
      progress: total > 0 ? this.positionM / total : 0,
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
