/**
 * Modelo físico de ciclismo para calcular la velocidad virtual.
 *
 *   P_rueda = η · P
 *   F_res(v) = m·g·(Crr·cosθ + sinθ) + ½·ρ·CdA·(v + v_viento)·|v + v_viento|
 *   m_eff · dv/dt = P_rueda / v − F_res(v)
 *
 * El integrador avanza la velocidad en el tiempo (con inercia), y
 * `steadyStateSpeed` resuelve el equilibrio para validar y para estimaciones.
 */

export const GRAVITY = 9.80665;

export interface BikePhysicsParams {
  /** Peso del ciclista (kg). */
  riderMassKg: number;
  /** Peso de la bici (kg). */
  bikeMassKg: number;
  /** Área frontal × coeficiente aerodinámico (m²). */
  cda: number;
  /** Coeficiente de rodadura. */
  crr: number;
  /** Eficiencia de la transmisión (0–1). */
  drivetrainEfficiency: number;
  /** Densidad del aire (kg/m³). Se ignora si se calcula por altitud. */
  airDensity: number;
  /** Viento de cara (m/s, positivo = en contra). */
  headwindMs: number;
  /** Masa equivalente de la inercia de las ruedas (kg). */
  wheelInertiaMassKg: number;
}

export const DEFAULT_PHYSICS: BikePhysicsParams = {
  riderMassKg: 75,
  bikeMassKg: 8.5,
  cda: 0.32,
  crr: 0.004,
  drivetrainEfficiency: 0.976,
  airDensity: 1.225,
  headwindMs: 0,
  wheelInertiaMassKg: 1.4,
};

/** Velocidad mínima usada para limitar la fuerza motriz al arrancar (m/s). */
export const MIN_DRIVE_SPEED_MS = 1.0;
/** Paso máximo de integración (s). */
const MAX_SUBSTEP_S = 0.05;

/**
 * Densidad del aire a una altitud y temperatura (atmósfera estándar,
 * aire seco). 0 m y 15 °C ⇒ ≈1.225 kg/m³.
 */
export function airDensityAt(altitudeM: number, temperatureC = 15): number {
  const h = Math.max(-500, Math.min(9000, altitudeM));
  const pressure = 101_325 * Math.pow(1 - 2.25577e-5 * h, 5.25588);
  return pressure / (287.058 * (temperatureC + 273.15));
}

/** Masa total que se desplaza (kg). */
export const totalMass = (p: BikePhysicsParams): number => p.riderMassKg + p.bikeMassKg;

/** Fuerza resistiva total (N) a velocidad `v` (m/s) y pendiente `grade` (fracción, 0.05 = 5 %). */
export function resistiveForce(v: number, grade: number, p: BikePhysicsParams): number {
  const theta = Math.atan(grade);
  const m = totalMass(p);
  const gravityAndRolling = m * GRAVITY * (p.crr * Math.cos(theta) + Math.sin(theta));
  const vAir = v + p.headwindMs;
  const aero = 0.5 * p.airDensity * p.cda * vAir * Math.abs(vAir);
  return gravityAndRolling + aero;
}

/** Potencia (W) en pedales necesaria para mantener `v` constante. */
export function powerForSpeed(v: number, grade: number, p: BikePhysicsParams): number {
  return (v * resistiveForce(v, grade, p)) / p.drivetrainEfficiency;
}

/**
 * Velocidad de equilibrio (m/s) para una potencia y pendiente dadas.
 * La función v·F(v) − η·P tiene una única raíz positiva (cúbica con
 * coeficiente principal positivo), así que la bisección es robusta.
 */
export function steadyStateSpeed(powerW: number, grade: number, p: BikePhysicsParams): number {
  const target = Math.max(0, powerW) * p.drivetrainEfficiency;
  const f = (v: number) => v * resistiveForce(v, grade, p) - target;
  // Sin potencia y con la gravedad no venciendo la rodadura: parado.
  if (target === 0 && resistiveForce(0, grade, p) >= 0) return 0;
  let lo = 0;
  let hi = 30;
  while (f(hi) < 0 && hi < 1000) hi *= 2;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < 0) lo = mid;
    else hi = mid;
    if (hi - lo < 1e-9) break;
  }
  return (lo + hi) / 2;
}

/**
 * Avanza la velocidad `dtS` segundos con potencia y pendiente constantes.
 * Euler semi-implícito con subpasos ≤ 50 ms. Nunca devuelve velocidades
 * negativas (no se rueda hacia atrás).
 */
export function stepSpeed(
  speedMs: number,
  powerW: number,
  grade: number,
  dtS: number,
  p: BikePhysicsParams,
): number {
  if (dtS <= 0) return speedMs;
  const mEff = totalMass(p) + p.wheelInertiaMassKg;
  const wheelPower = Math.max(0, powerW) * p.drivetrainEfficiency;
  const steps = Math.max(1, Math.ceil(dtS / MAX_SUBSTEP_S));
  const h = dtS / steps;
  let v = Math.max(0, speedMs);
  for (let i = 0; i < steps; i++) {
    const drive = wheelPower / Math.max(v, MIN_DRIVE_SPEED_MS);
    const a = (drive - resistiveForce(v, grade, p)) / mEff;
    v = Math.max(0, v + a * h);
  }
  return v;
}
