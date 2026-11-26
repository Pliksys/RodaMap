import { bestAveragePower } from '../workout/ftp-test';

/** Ventanas de los récords de potencia (s). */
export const RECORD_WINDOWS = [5, 60, 300, 1200, 3600] as const;
export type RecordWindow = (typeof RECORD_WINDOWS)[number];

export const RECORD_LABEL: Record<RecordWindow, string> = { 5: '5″', 60: '1′', 300: '5′', 1200: '20′', 3600: '60′' };

export type PowerBests = Partial<Record<RecordWindow, number>>;

/** Mejores potencias medias de una actividad (serie a 1 Hz). */
export function powerBests(powerPerSecond: readonly (number | null)[]): PowerBests {
  const out: PowerBests = {};
  for (const w of RECORD_WINDOWS) {
    const b = bestAveragePower(powerPerSecond, w);
    if (b != null && b > 0) out[w] = Math.round(b);
  }
  return out;
}

export interface PowerRecord {
  watts: number;
  activityId: string;
  startedAt: number;
}

/** Récords absolutos a partir de las mejores marcas de cada actividad. */
export function allTimeRecords(
  activities: { id: string; startedAt: number; bests: PowerBests | null }[],
): Partial<Record<RecordWindow, PowerRecord>> {
  const rec: Partial<Record<RecordWindow, PowerRecord>> = {};
  for (const a of activities) {
    for (const w of RECORD_WINDOWS) {
      const v = a.bests?.[w];
      if (v != null && v > (rec[w]?.watts ?? 0)) rec[w] = { watts: v, activityId: a.id, startedAt: a.startedAt };
    }
  }
  return rec;
}

/** Ventanas en las que `bests` supera a los récords previos. */
export function newRecords(
  bests: PowerBests,
  previous: Partial<Record<RecordWindow, PowerRecord>>,
): { window: RecordWindow; watts: number; previous: number | null }[] {
  return RECORD_WINDOWS.flatMap((w) => {
    const v = bests[w];
    const prev = previous[w]?.watts ?? null;
    return v != null && (prev == null || v > prev) ? [{ window: w, watts: v, previous: prev }] : [];
  });
}
