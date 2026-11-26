import { steadyStateSpeed, type BikePhysicsParams } from '../physics/bike-model';

/** Punto de un perfil reducido: distancia (m) y elevación (m). */
export interface ProfilePoint {
  d: number;
  e: number;
}

/**
 * Tiempo estimado (s) para recorrer un perfil a potencia constante, usando
 * la velocidad de equilibrio del modelo físico en cada tramo. La pendiente
 * de cada tramo se recorta a ±25 % y la velocidad mínima es 1 m/s.
 */
export function estimateRideTimeS(profile: ProfilePoint[], powerW: number, physics: BikePhysicsParams): number {
  let t = 0;
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!;
    const b = profile[i]!;
    const dd = b.d - a.d;
    if (dd <= 0) continue;
    const grade = Math.max(-0.25, Math.min(0.25, (b.e - a.e) / dd));
    t += dd / Math.max(1, steadyStateSpeed(powerW, grade, physics));
  }
  return t;
}
