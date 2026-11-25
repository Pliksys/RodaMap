/**
 * Contratos comunes de dispositivos. Los adaptadores BLE reales (fase 2) y
 * los simuladores implementan las mismas interfaces; el RideEngine sólo ve
 * lecturas (`SensorReadings`) y emite comandos (`TrainerControl`).
 */

export type Unsubscribe = () => void;

export interface TrainerReading {
  powerW: number;
  cadenceRpm?: number;
  /** Velocidad que reporta el rodillo (sólo informativa: usamos la virtual). */
  speedKmh?: number;
}

export interface HeartRateReading {
  bpm: number;
}

export type TrainerMode =
  | { kind: 'none' }
  | { kind: 'erg'; targetPowerW: number }
  | { kind: 'simulation'; grade: number; crr?: number; cwKgPerM?: number; windSpeedMs?: number };

export interface TrainerCapabilities {
  erg: boolean;
  simulation: boolean;
}

/** Control del rodillo. */
export interface TrainerControl {
  readonly capabilities: TrainerCapabilities;
  setMode(mode: TrainerMode): Promise<void>;
}

/** Últimas lecturas de todos los sensores, con su marca de tiempo (ms). */
export interface SensorReadings {
  powerW: number | null;
  cadenceRpm: number | null;
  heartRateBpm: number | null;
}

/** Acciones abstractas de mandos y botones (fase 5 las usará el modo libre). */
export type ControllerAction = 'steerLeft' | 'steerRight' | 'straight' | 'uTurn' | 'action1' | 'action2';
