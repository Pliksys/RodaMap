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
  /**
   * Vuelta automática cada tantos metros (como el auto lap de Garmin). Sin
   * ella (0 o null), las vueltas son las del circuito.
   */
  autoLapM?: number | null;
}

/** Vuelta terminada (para el aviso en pantalla y los laps del .fit). */
export interface SplitInfo {
  /** Número de vuelta (1, 2, …). */
  index: number;
  /** Duración de la vuelta (s en movimiento). */
  timeS: number;
  distanceM: number;
  avgPowerW: number;
  avgSpeedMs: number;
}

export interface TrainerLog {
  mode: 'sim' | 'erg' | null;
  /** Pendiente aceptada por el rodillo (fracción), en simulación. */
  grade?: number;
  /** Vatios objetivo aceptados, en ERG. */
  targetW?: number;
  rejected: number;
}

/**
 * Estado de una sesión a medias, serializable (JSON): se guarda cada pocos
 * segundos para poder continuar la ruta si la app se cierra.
 */
export interface RideEngineState {
  elapsedS: number;
  positionM: number;
  riddenM: number;
  lap: number;
  lapStartsS: number[];
  ascentM: number;
  samples: RideSample[];
  nextSampleAtS: number;
  energyJ: number;
  maxPowerW: number;
  hrSum: number;
  hrTime: number;
  maxHr: number;
  cadSum: number;
  cadTime: number;
  loop: boolean;
  /** Vuelta en curso (auto lap o circuito); ausente en guardados antiguos. */
  split?: number;
  splitStartS?: number;
  splitStartM?: number;
  splitStartEnergyJ?: number;
  lastSplit?: SplitInfo | null;
}

/** Resumen de un estado guardado (para guardar la actividad sin reabrir la ruta). */
export function summarizeRideState(
  s: Pick<RideEngineState, 'elapsedS' | 'riddenM' | 'ascentM' | 'energyJ' | 'maxPowerW' | 'hrSum' | 'hrTime' | 'maxHr' | 'cadSum' | 'cadTime'>,
): RideSummary {
  return {
    elapsedS: s.elapsedS,
    distanceM: s.riddenM,
    ascentM: s.ascentM,
    avgPowerW: s.elapsedS > 0 ? s.energyJ / s.elapsedS : 0,
    maxPowerW: s.maxPowerW,
    avgSpeedMs: s.elapsedS > 0 ? s.riddenM / s.elapsedS : 0,
    avgHeartRateBpm: s.hrTime > 0 ? s.hrSum / s.hrTime : null,
    maxHeartRateBpm: s.hrTime > 0 ? s.maxHr : null,
    avgCadenceRpm: s.cadTime > 0 ? s.cadSum / s.cadTime : null,
  };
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
  /**
   * Lo que el rodillo ha aceptado en ese momento (diagnóstico): pendiente en
   * simulación (fracción) o vatios en ERG, y órdenes rechazadas acumuladas.
   * Sin rodillo real, ausente.
   */
  trainer?: TrainerLog;
  /** Vuelta del circuito (1, 2, …). */
  lap: number;
  /**
   * Vuelta del .fit (1, 2, …): la automática por distancia o, sin ella, la del
   * circuito. Ausente en actividades antiguas (entonces vale `lap`).
   */
  split?: number;
}

export interface RideSnapshot {
  status: RideStatus;
  elapsedS: number;
  /** Distancia acumulada recorrida en la sesión (m). */
  distanceM: number;
  /** Posición sobre la ruta (m). */
  positionM: number;
  /** Vuelta actual del circuito (1, 2, …). */
  lap: number;
  /** Vuelta actual (auto lap o circuito) y lo que lleva. */
  split: number;
  splitElapsedS: number;
  splitDistanceM: number;
  /** Última vuelta terminada (null: ninguna aún). */
  lastSplit: SplitInfo | null;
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
  private readonly cfg: Required<Omit<RideEngineConfig, 'startDistanceM' | 'autoLapM'>>;
  private autoLapM: number | null;
  private status: RideStatus = 'ready';
  private elapsedS = 0;
  /** Posición sobre la ruta. */
  private positionM: number;
  /** Distancia acumulada recorrida. */
  private riddenM = 0;
  private lap = 1;
  /** Tiempo en movimiento al inicio de cada vuelta. */
  private lapStartsS: number[] = [0];
  private split = 1;
  private splitStartS = 0;
  private splitStartM = 0;
  private splitStartEnergyJ = 0;
  private lastSplit: SplitInfo | null = null;
  private speedMs = 0;
  private ascentM = 0;
  private routeState: RouteState;
  private lastReadings: SensorReadings = { powerW: null, cadenceRpm: null, heartRateBpm: null };
  private samples: RideSample[] = [];
  private trainerLog: TrainerLog | null = null;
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
    this.autoLapM = config.autoLapM && config.autoLapM > 0 ? config.autoLapM : null;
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

    // Vueltas: por distancia con auto lap; si no, al dar la vuelta al circuito.
    if (this.autoLapM) {
      while (this.riddenM >= this.splitStartM + this.autoLapM) this.closeSplit(this.splitStartM + this.autoLapM);
    } else if (wrapped) {
      this.closeSplit(this.riddenM);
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
      split: this.split,
      ...(this.trainerLog ? { trainer: this.trainerLog } : {}),
    });
  }

  /** Cierra la vuelta en curso; la siguiente empieza en `atM` (distancia recorrida). */
  private closeSplit(atM: number): void {
    const timeS = this.elapsedS - this.splitStartS;
    const distanceM = atM - this.splitStartM;
    this.lastSplit = {
      index: this.split,
      timeS,
      distanceM,
      avgPowerW: timeS > 0 ? (this.energyJ - this.splitStartEnergyJ) / timeS : 0,
      avgSpeedMs: timeS > 0 ? distanceM / timeS : 0,
    };
    this.split += 1;
    this.splitStartS = this.elapsedS;
    this.splitStartM = atM;
    this.splitStartEnergyJ = this.energyJ;
  }

  /** Cambia la vuelta automática (metros; 0 o null = vueltas del circuito). */
  setAutoLap(m: number | null): void {
    this.autoLapM = m && m > 0 ? m : null;
  }

  /** Estado para guardar (copia: no cambia aunque la sesión siga). */
  exportState(): RideEngineState {
    return {
      elapsedS: this.elapsedS,
      positionM: this.positionM,
      riddenM: this.riddenM,
      lap: this.lap,
      lapStartsS: [...this.lapStartsS],
      ascentM: this.ascentM,
      samples: this.samples.slice(),
      nextSampleAtS: this.nextSampleAtS,
      energyJ: this.energyJ,
      maxPowerW: this.maxPowerW,
      hrSum: this.hrSum,
      hrTime: this.hrTime,
      maxHr: this.maxHr,
      cadSum: this.cadSum,
      cadTime: this.cadTime,
      loop: this.cfg.loop,
      split: this.split,
      splitStartS: this.splitStartS,
      splitStartM: this.splitStartM,
      splitStartEnergyJ: this.splitStartEnergyJ,
      lastSplit: this.lastSplit,
    };
  }

  /** Continúa una sesión guardada: queda en pausa en el mismo punto de la ruta. */
  restore(s: RideEngineState): void {
    this.elapsedS = s.elapsedS;
    this.positionM = Math.min(Math.max(0, s.positionM), this.cfg.route.totalDistanceM);
    this.riddenM = s.riddenM;
    this.lap = s.lap;
    this.lapStartsS = [...s.lapStartsS];
    this.ascentM = s.ascentM;
    this.samples = s.samples.slice();
    this.nextSampleAtS = s.nextSampleAtS;
    this.energyJ = s.energyJ;
    this.maxPowerW = s.maxPowerW;
    this.hrSum = s.hrSum;
    this.hrTime = s.hrTime;
    this.maxHr = s.maxHr;
    this.cadSum = s.cadSum;
    this.cadTime = s.cadTime;
    this.cfg.loop = s.loop;
    // Guardados de antes de las vueltas automáticas: la vuelta es la del circuito.
    this.split = s.split ?? s.lap;
    this.splitStartS = s.splitStartS ?? s.lapStartsS.at(-1) ?? 0;
    this.splitStartM = s.splitStartM ?? s.samples.find((x) => x.lap === s.lap)?.distanceM ?? 0;
    this.splitStartEnergyJ =
      s.splitStartEnergyJ ?? (s.elapsedS > 0 ? (s.energyJ * this.splitStartS) / s.elapsedS : 0);
    this.lastSplit = s.lastSplit ?? null;
    this.speedMs = 0;
    this.routeState = routeStateAt(this.cfg.route, this.positionM);
    this.status = this.elapsedS > 0 ? 'paused' : 'ready';
  }

  /** Estado del rodillo que se anota en las siguientes muestras (null: sin rodillo). */
  setTrainerLog(log: TrainerLog | null): void {
    this.trainerLog = log;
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
    // Sin copiar las muestras: se llama a 10 Hz.
    return summarizeRideState({
      elapsedS: this.elapsedS,
      riddenM: this.riddenM,
      ascentM: this.ascentM,
      energyJ: this.energyJ,
      maxPowerW: this.maxPowerW,
      hrSum: this.hrSum,
      hrTime: this.hrTime,
      maxHr: this.maxHr,
      cadSum: this.cadSum,
      cadTime: this.cadTime,
    });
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
      split: this.split,
      splitElapsedS: this.elapsedS - this.splitStartS,
      splitDistanceM: this.riddenM - this.splitStartM,
      lastSplit: this.lastSplit,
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
