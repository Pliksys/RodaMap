/**
 * Fitness Machine Service (FTMS, Bluetooth SIG). Decodificación de datos de
 * bicicleta indoor y codificación de órdenes del punto de control. Puro, sin BLE.
 */
import { ByteReader, clampInt, le16 } from './bytes';

export interface IndoorBikeData {
  speedKmh?: number;
  averageSpeedKmh?: number;
  cadenceRpm?: number;
  averageCadenceRpm?: number;
  totalDistanceM?: number;
  resistanceLevel?: number;
  powerW?: number;
  averagePowerW?: number;
  totalEnergyKcal?: number;
  heartRateBpm?: number;
  elapsedTimeS?: number;
  remainingTimeS?: number;
}

/** Indoor Bike Data (0x2AD2). Los campos presentes dependen de los flags. */
export function parseIndoorBikeData(bytes: ArrayLike<number>): IndoorBikeData {
  const r = new ByteReader(bytes);
  const flags = r.u16();
  const has = (bit: number) => (flags & (1 << bit)) !== 0;
  const out: IndoorBikeData = {};
  // Ojo: el bit 0 ("More Data") a 0 significa que SÍ viene la velocidad instantánea.
  if (!has(0)) out.speedKmh = r.u16() / 100;
  if (has(1)) out.averageSpeedKmh = r.u16() / 100;
  if (has(2)) out.cadenceRpm = r.u16() / 2;
  if (has(3)) out.averageCadenceRpm = r.u16() / 2;
  if (has(4)) out.totalDistanceM = r.u24();
  if (has(5)) out.resistanceLevel = r.s16();
  if (has(6)) out.powerW = r.s16();
  if (has(7)) out.averagePowerW = r.s16();
  if (has(8)) {
    out.totalEnergyKcal = r.u16();
    r.skip(3); // energía por hora (u16) y por minuto (u8)
  }
  if (has(9)) out.heartRateBpm = r.u8();
  if (has(10)) r.skip(1); // equivalente metabólico
  if (has(11)) out.elapsedTimeS = r.u16();
  if (has(12)) out.remainingTimeS = r.u16();
  return out;
}

export interface FitnessMachineFeatures {
  cadence: boolean;
  powerMeasurement: boolean;
  heartRate: boolean;
  /** Se puede fijar potencia objetivo (ERG). */
  powerTarget: boolean;
  resistanceTarget: boolean;
  /** Se pueden enviar parámetros de simulación (pendiente, viento, Crr, Cw). */
  simulation: boolean;
}

/** Fitness Machine Feature (0x2ACC): 2 campos de 32 bits. */
export function parseFitnessMachineFeature(bytes: ArrayLike<number>): FitnessMachineFeatures {
  const r = new ByteReader(bytes);
  const machine = r.u32();
  const target = r.u32();
  const m = (bit: number) => (machine & 2 ** bit) !== 0;
  const t = (bit: number) => (target & 2 ** bit) !== 0;
  return {
    cadence: m(1),
    heartRate: m(10),
    powerMeasurement: m(14),
    resistanceTarget: t(2),
    powerTarget: t(3),
    simulation: t(13),
  };
}

export interface PowerRange {
  minW: number;
  maxW: number;
  incrementW: number;
}

/** Supported Power Range (0x2AD8). */
export function parseSupportedPowerRange(bytes: ArrayLike<number>): PowerRange {
  const r = new ByteReader(bytes);
  return { minW: r.s16(), maxW: r.s16(), incrementW: r.u16() };
}

export const FtmsOpCode = {
  requestControl: 0x00,
  reset: 0x01,
  setTargetResistance: 0x04,
  setTargetPower: 0x05,
  startOrResume: 0x07,
  stopOrPause: 0x08,
  setIndoorBikeSimulation: 0x11,
  responseCode: 0x80,
} as const;

export const FtmsResult = {
  success: 0x01,
  notSupported: 0x02,
  invalidParameter: 0x03,
  operationFailed: 0x04,
  controlNotPermitted: 0x05,
} as const;

export const ftmsCommand = {
  requestControl: (): number[] => [FtmsOpCode.requestControl],
  reset: (): number[] => [FtmsOpCode.reset],
  start: (): number[] => [FtmsOpCode.startOrResume],
  /** ERG: potencia objetivo en vatios. */
  setTargetPower: (watts: number): number[] => [
    FtmsOpCode.setTargetPower,
    ...le16(clampInt(watts, -32768, 32767)),
  ],
  /**
   * Simulación: pendiente (fracción, 0.05 = 5 %), viento (m/s, + = de cara),
   * Crr y Cw (= ½·ρ·CdA, kg/m).
   */
  setSimulation: (p: { grade: number; windSpeedMs?: number; crr?: number; cwKgPerM?: number }): number[] => [
    FtmsOpCode.setIndoorBikeSimulation,
    ...le16(clampInt((p.windSpeedMs ?? 0) * 1000, -32768, 32767)),
    ...le16(clampInt(p.grade * 100 * 100, -32768, 32767)), // resolución 0.01 %
    clampInt((p.crr ?? 0.004) * 10000, 0, 255),
    clampInt((p.cwKgPerM ?? 0.51) * 100, 0, 255),
  ],
};

export interface ControlPointResponse {
  requestOpCode: number;
  result: number;
  ok: boolean;
}

/** Respuesta del punto de control (0x80, opcode, resultado), o null si no lo es. */
export function parseControlPointResponse(bytes: ArrayLike<number>): ControlPointResponse | null {
  if (bytes.length < 3 || bytes[0] !== FtmsOpCode.responseCode) return null;
  const result = bytes[2]!;
  return { requestOpCode: bytes[1]!, result, ok: result === FtmsResult.success };
}

export const describeFtmsResult = (result: number): string =>
  ({
    [FtmsResult.success]: 'correcto',
    [FtmsResult.notSupported]: 'no soportado',
    [FtmsResult.invalidParameter]: 'parámetro no válido',
    [FtmsResult.operationFailed]: 'operación fallida',
    [FtmsResult.controlNotPermitted]: 'control no permitido',
  })[result] ?? `código ${result}`;
