/** Estadísticas de entrenamiento para la pantalla de Inicio. */

export interface ActivityStat {
  startedAt: number;
  elapsedS: number;
  distanceM: number;
  ascentM: number;
  avgPowerW: number | null;
  /** Potencia normalizada, si se conoce (si no, se usa la media). */
  normalizedPowerW?: number | null;
}

export interface DayTotal {
  /** Inicio del día (ms, hora local). */
  dayStart: number;
  elapsedS: number;
}

export interface WeekSummary {
  /** Lunes 00:00 de la semana (ms, hora local). */
  weekStart: number;
  activities: number;
  elapsedS: number;
  distanceM: number;
  ascentM: number;
  /** Trabajo en kJ (potencia media × tiempo). */
  kJ: number;
  tss: number;
  /** Lunes → domingo. */
  days: DayTotal[];
}

const DAY_MS = 86_400_000;

/** Inicio del día local de `ms`. */
export function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Lunes 00:00 (local) de la semana de `ms`. */
export function startOfWeek(ms: number): number {
  const d = new Date(startOfDay(ms));
  const dow = (d.getDay() + 6) % 7; // lunes = 0
  d.setDate(d.getDate() - dow);
  return d.getTime();
}

/** Añade días respetando cambios de hora. */
function addDays(ms: number, n: number): number {
  const d = new Date(ms);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

/**
 * TSS = horas × IF² × 100, con IF = potencia (normalizada o media) / FTP.
 * Con la potencia media el TSS se subestima en sesiones con cambios de ritmo.
 */
export function trainingStressScore(seconds: number, powerW: number | null | undefined, ftpW: number): number {
  if (!powerW || powerW <= 0 || ftpW <= 0 || seconds <= 0) return 0;
  const intensity = powerW / ftpW;
  return (seconds / 3600) * intensity * intensity * 100;
}

export function weekSummary(activities: ActivityStat[], nowMs: number, ftpW: number): WeekSummary {
  const weekStart = startOfWeek(nowMs);
  const weekEnd = addDays(weekStart, 7);
  const days: DayTotal[] = Array.from({ length: 7 }, (_, i) => ({ dayStart: addDays(weekStart, i), elapsedS: 0 }));
  const sum: WeekSummary = { weekStart, activities: 0, elapsedS: 0, distanceM: 0, ascentM: 0, kJ: 0, tss: 0, days };
  for (const a of activities) {
    if (a.startedAt < weekStart || a.startedAt >= weekEnd) continue;
    sum.activities += 1;
    sum.elapsedS += a.elapsedS;
    sum.distanceM += a.distanceM;
    sum.ascentM += a.ascentM;
    sum.kJ += ((a.avgPowerW ?? 0) * a.elapsedS) / 1000;
    sum.tss += trainingStressScore(a.elapsedS, a.normalizedPowerW ?? a.avgPowerW, ftpW);
    const idx = days.findIndex((d, i) => a.startedAt >= d.dayStart && (i === 6 || a.startedAt < days[i + 1]!.dayStart));
    if (idx >= 0) days[idx]!.elapsedS += a.elapsedS;
  }
  return sum;
}

/**
 * Racha: días consecutivos con actividad terminando hoy (o ayer, si hoy aún
 * no se ha entrenado).
 */
export function streakDays(activityTimes: number[], nowMs: number): number {
  const days = new Set(activityTimes.map(startOfDay));
  let day = startOfDay(nowMs);
  if (!days.has(day)) day = addDays(day, -1);
  let n = 0;
  while (days.has(day)) {
    n += 1;
    day = addDays(day, -1);
  }
  return n;
}

export { DAY_MS };
