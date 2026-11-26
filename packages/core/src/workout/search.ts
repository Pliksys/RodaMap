import { workoutMetrics, type Workout } from './model';

export interface WorkoutFilter {
  query?: string;
  category?: string | null;
  /** Rango de duración en minutos. */
  minMinutes?: number;
  maxMinutes?: number;
  /** Rango de TSS (con el FTP dado). */
  minTss?: number;
  maxTss?: number;
}

/** Normaliza para buscar sin tildes ni mayúsculas. */
export const normalizeText = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Filtra entrenos por texto (nombre, descripción, tipo), tipo, duración y TSS. */
export function filterWorkouts<T extends Workout & { category?: string | null }>(
  list: T[],
  f: WorkoutFilter,
  ftpW: number,
): T[] {
  const q = f.query ? normalizeText(f.query.trim()) : '';
  return list.filter((w) => {
    if (f.category && w.category !== f.category) return false;
    if (q) {
      const hay = normalizeText(`${w.name} ${w.description ?? ''} ${w.category ?? ''}`);
      if (!q.split(/\s+/).every((t) => hay.includes(t))) return false;
    }
    const needsMetrics = f.minMinutes != null || f.maxMinutes != null || f.minTss != null || f.maxTss != null;
    if (!needsMetrics) return true;
    const m = workoutMetrics(w, ftpW);
    const mins = m.durationS / 60;
    if (f.minMinutes != null && mins < f.minMinutes) return false;
    if (f.maxMinutes != null && mins > f.maxMinutes) return false;
    if (f.minTss != null && m.tss < f.minTss) return false;
    if (f.maxTss != null && m.tss > f.maxTss) return false;
    return true;
  });
}
