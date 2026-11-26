import { startOfDay } from './weekly';

/**
 * Curva de forma (modelo de impulso-respuesta de Banister, como en
 * TrainingPeaks):
 * - CTL (fitness): media exponencial del TSS diario con constante de 42 días;
 * - ATL (fatiga): ídem con 7 días;
 * - TSB (forma) = CTL − ATL del día anterior.
 */

export interface FitnessDay {
  /** Inicio del día (ms, hora local). */
  day: number;
  tss: number;
  ctl: number;
  atl: number;
  tsb: number;
}

export const CTL_DAYS = 42;
export const ATL_DAYS = 7;

/** Suma el TSS por día local. */
export function dailyTss(activities: { startedAt: number; tss: number | null }[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const a of activities) {
    if (!a.tss) continue;
    const d = startOfDay(a.startedAt);
    m.set(d, (m.get(d) ?? 0) + a.tss);
  }
  return m;
}

const nextDay = (ms: number) => {
  const d = new Date(ms);
  d.setDate(d.getDate() + 1);
  return d.getTime();
};

/** Serie diaria desde `fromMs` hasta `toMs` (ambos incluidos), empezando con CTL = ATL = 0. */
export function fitnessSeries(tssByDay: Map<number, number>, fromMs: number, toMs: number): FitnessDay[] {
  const out: FitnessDay[] = [];
  let ctl = 0;
  let atl = 0;
  const kC = 1 - Math.exp(-1 / CTL_DAYS);
  const kA = 1 - Math.exp(-1 / ATL_DAYS);
  const end = startOfDay(toMs);
  for (let d = startOfDay(fromMs); d <= end; d = nextDay(d)) {
    const tss = tssByDay.get(d) ?? 0;
    const tsb = ctl - atl; // forma con la que se llega al día
    ctl += (tss - ctl) * kC;
    atl += (tss - atl) * kA;
    out.push({ day: d, tss, ctl, atl, tsb });
  }
  return out;
}

/** Descripción de la forma (TSB) para la UI. */
export function formLabel(tsb: number): { label: string; tone: 'fresh' | 'neutral' | 'tired' | 'overreached' } {
  if (tsb > 15) return { label: 'Muy fresco', tone: 'fresh' };
  if (tsb > 5) return { label: 'Fresco', tone: 'fresh' };
  if (tsb > -10) return { label: 'Equilibrado', tone: 'neutral' };
  if (tsb > -30) return { label: 'Cargado', tone: 'tired' };
  return { label: 'Muy cargado', tone: 'overreached' };
}
