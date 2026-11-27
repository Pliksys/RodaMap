/**
 * Zonas de entrenamiento.
 * - Potencia: 7 zonas de Coggan en % del FTP.
 * - Pulso: 5 zonas por % de FC máxima o por Karvonen (% de la reserva
 *   cardiaca: FCreposo + % × (FCmáx − FCreposo)).
 */
import { powerZone } from '../workout/model';

export interface Zone {
  /** 1..n */
  index: number;
  name: string;
  /** Límites (W o ppm); `max` null = sin límite superior. */
  min: number;
  max: number | null;
  color: string;
}

export const POWER_ZONE_DEFS = [
  { name: 'Recuperación', to: 0.55, color: '#7a7f8c' },
  { name: 'Resistencia', to: 0.75, color: '#3b82f6' },
  { name: 'Tempo', to: 0.9, color: '#22c55e' },
  { name: 'Umbral', to: 1.05, color: '#facc15' },
  { name: 'VO2max', to: 1.2, color: '#f97316' },
  { name: 'Anaeróbico', to: 1.5, color: '#ef4444' },
  { name: 'Neuromuscular', to: null, color: '#a21caf' },
] as const;

export const HR_ZONE_DEFS = [
  { name: 'Muy suave', to: 0.6, color: '#7a7f8c' },
  { name: 'Suave', to: 0.7, color: '#3b82f6' },
  { name: 'Moderada', to: 0.8, color: '#22c55e' },
  { name: 'Intensa', to: 0.9, color: '#f97316' },
  { name: 'Máxima', to: null, color: '#ef4444' },
] as const;

export type HrZoneMethod = 'max' | 'karvonen';

export interface HrProfile {
  maxHr: number;
  restHr: number;
  method: HrZoneMethod;
}

/** Zonas de potencia en vatios para un FTP. */
export function powerZones(ftpW: number): Zone[] {
  let min = 0;
  return POWER_ZONE_DEFS.map((z, i) => {
    const max = z.to == null ? null : Math.round(z.to * ftpW);
    const zone = { index: i + 1, name: z.name, min, max, color: z.color };
    if (max != null) min = max + 1;
    return zone;
  });
}

/** Pulso correspondiente a una fracción según el método. */
const hrAt = (f: number, p: HrProfile) =>
  Math.round(p.method === 'karvonen' ? p.restHr + f * (p.maxHr - p.restHr) : f * p.maxHr);

/** Zonas de pulso en ppm. La zona 1 empieza al 50 %. */
export function hrZones(p: HrProfile): Zone[] {
  let min = hrAt(0.5, p);
  return HR_ZONE_DEFS.map((z, i) => {
    const max = z.to == null ? p.maxHr : hrAt(z.to, p);
    const zone = { index: i + 1, name: z.name, min, max: z.to == null ? null : max, color: z.color };
    min = max + 1;
    return zone;
  });
}

/** Zona (1..7) de una potencia. */
export function powerZoneOf(watts: number, ftpW: number): Zone {
  const idx = powerZone(watts / ftpW);
  return powerZones(ftpW)[idx - 1]!;
}

/** Zona (1..5) de un pulso; por debajo de la zona 1 cuenta como zona 1. */
export function hrZoneOf(bpm: number, p: HrProfile): Zone {
  const zones = hrZones(p);
  return zones.find((z) => z.max == null || bpm <= z.max) ?? zones[zones.length - 1]!;
}

/** Segundos en cada zona a partir de una serie a 1 Hz (los nulos no cuentan). */
export function timeInZones(values: readonly (number | null)[], zoneOf: (v: number) => Zone, zoneCount: number): number[] {
  const out = new Array(zoneCount).fill(0) as number[];
  for (const v of values) {
    if (v == null) continue;
    const i = zoneOf(v).index - 1;
    out[i] = (out[i] ?? 0) + 1;
  }
  return out;
}
